/**
 * ASC job dispatch (V11-09): which job an idle ASC takes next.
 *
 * Candidate jobs (stacking, rehandle, truck pick, pad retrieval), the single-ASC
 * pick and the twin-block ascDispatch decision (request and reply), and the
 * commit that starts a planned job (reservations, plan, KPIs, AscJobAssigned).
 */
import type { EngineContext } from '../context'
import { commitYield, countGantry, install, planJob, type JobPlan } from './ascReservations'
import { ascKpi, ascsOfBlock, blockOf, blockedByOlderClaim, freePadFor, isRetrievable, isTruckJob, lockStack, pumpRehandle, stallOf } from './ascStorage'
import { blockPadPlace } from '../landCarrierGraph'
import { isPlaceFree } from '../twinPositions'
import { reserve } from '../reservations'
import { ascIndexOf, type AscJob, type AscOutage, type AscState, type SimState } from '../state'
import {
  ASC_MIN_SEPARATION_M,
  PARK_UNTIL_S,
  boxSpan,
  parseYardSlotId,
  railEndZ,
  railStartZ,
  slotZ,
} from '../yardLayout'
import { outOfService } from './ascOutage'
import { freeLandPads } from './landCarriers'
import { earlyPickReady, preRetrievalOn, truckReadyForPick } from './landside'
import { parkWindows, truncateParkHolds } from './ascRail'

/** Commit a planned job: reserve, install the plan, update KPIs, announce. */
export function startJob(ctx: EngineContext, asc: AscState, job: AscJob, plan: JobPlan): void {
  const { state } = ctx
  const { trip, start } = plan
  const twin = plan.railWindows.length > 0 || plan.yield !== null || plan.park.length > 0
  if (plan.yield) commitYield(ctx, plan.yield, asc)

  job.ascId = asc.id
  asc.jobId = job.id
  const yardBlock = state.yardBlocks[job.blockId]
  if (yardBlock) yardBlock.progressAt = state.now
  if (job.kind === 'retrieve' && !isTruckJob(job)) state.wtpPads[job.wtpPadId].claimedBy = asc.id
  if (job.kind === 'retrieve' || job.kind === 'rehandle') lockStack(state, job)
  state.reservations = truncateParkHolds(state.reservations, asc.id, start)
  const reservations = reserve(state, asc.id, plan.padWindows.concat(plan.railWindows), start)
  for (const w of plan.park)
    state.reservations.push({ id: state.nextReservationId++, zone: w.zone, holder: asc.id, from: start + w.from, to: PARK_UNTIL_S })
  install(asc, trip, start)
  asc.gantryZ = trip.gantry
  asc.trolleyX = trip.trolley
  asc.hoistY = trip.hoist
  asc.status = 'job-assigned'

  const kpi = ascKpi(state, asc.id)
  kpi.jobs++
  kpi.padWaitS += plan.padWaitS
  if (twin) {
    kpi.railWaitS = (kpi.railWaitS ?? 0) + plan.railWaitS
    kpi.busyS = (kpi.busyS ?? 0) + trip.t
  }
  const d = countGantry(trip)
  kpi.gantryM += d.gantry
  kpi.trolleyM += d.trolley
  kpi.hoistM += d.hoist
  ctx.schedule('AscJobAssigned', state.now, { equipment: [asc.id], containers: [job.containerId], jobs: [job.id] }, {
    ascId: asc.id,
    blockId: asc.blockId,
    jobId: job.id,
    containerId: job.containerId,
    wtpPadId: job.wtpPadId,
    yardSlotId: job.yardSlotId ?? '',
    departAt: start,
    reservations,
    ...(twin ? { railWaitS: Math.round(plan.railWaitS * 1000) / 1000 } : {}),
    ...(job.kind === 'rehandle' ? { rehandle: true as const, targetSlotId: job.targetSlotId ?? '' } : {}),
    ...(isTruckJob(job) ? { stallId: job.stallId as string, truckId: job.truckId as string } : {}),
    ...(isEarly(state, job) ? { early: true as const } : {}),
  })
}

/** TT-R17: a pick retrieval that starts before its truck stands in its stall (the truck is still driving in). */
export function isEarly(state: SimState, job: AscJob): boolean {
  return job.kind === 'retrieve' && isTruckJob(job) && state.trucks[job.truckId as string]?.atStallAt === null
}

/**
 * TT-R17: pick retrievals the ASC may start ahead of the truck (only with the `pre-retrieval` ascDispatch strategy): the
 * stall is reserved, the truck is close, the box is on top of its stack and nothing digs it out.
 */
function earlyTruckPicks(ctx: EngineContext, blockId: string): AscJob[] {
  const { state } = ctx
  if (!preRetrievalOn(ctx.config)) return []
  return Object.values(state.ascJobs).filter(
    (j) =>
      j.kind === 'retrieve' &&
      isTruckJob(j) &&
      j.blockId === blockId &&
      j.ascId === null &&
      earlyPickReady(state, j) &&
      isRetrievable(state, j) &&
      !Object.values(state.ascJobs).some((r) => r.kind === 'rehandle' && r.containerId === j.containerId),
  )
}

/** Truck pick retrievals that can start now: the truck stands at its stall with a free chassis, the box is on top of its stack. */
function readyTruckPicks(state: SimState, blockId: string): AscJob[] {
  return Object.values(state.ascJobs).filter(
    (j) =>
      j.kind === 'retrieve' &&
      isTruckJob(j) &&
      j.blockId === blockId &&
      j.ascId === null &&
      truckReadyForPick(state, j) &&
      isRetrievable(state, j) &&
      !Object.values(state.ascJobs).some((r) => r.kind === 'rehandle' && r.containerId === j.containerId),
  )
}

/** Pads a block keeps free when it sets out a box for a truck that has no place yet: trucks with a place need them first. */
const PADS_KEPT = 2

/**
 * #577: a retrieval to a landside pad may start: the truck it is for has its place beside the gate, so the pad is free again
 * soon, or with `fetchAhead` pads are to spare; a train's box (#564) has its place in the row.
 */
function landPickReady(ctx: EngineContext, job: AscJob): boolean {
  if (!job.landPad) return false
  if (job.trainId !== undefined) return true
  const truck = ctx.state.trucks[job.truckId ?? '']
  if (!truck) return false
  return truck.stallId !== null || (ctx.config.landside?.handover?.fetchAhead === true && freeLandPads(ctx, job.blockId).length > PADS_KEPT)
}

/**
 * Next export retrieval to a WTP pad that can start now: oldest first, box on top, a pad free (set on the job). `land`: the
 * next box a truck beside the gate waits for, to a landside pad (#577). `can`: pass over a box no crane can serve now (#664).
 */
function nextPadRetrieval(ctx: EngineContext, blockId: string, land = false, can?: (j: AscJob) => boolean): AscJob | undefined {
  const { state } = ctx
  const open = Object.values(state.ascJobs).filter((j) => j.kind === 'retrieve' && j.blockId === blockId && j.ascId === null && (land ? landPickReady(ctx, j) : j.truckId === undefined && !j.landPad))
  // a truck's driver waits, a train has hours
  if (land) open.sort((a, b) => Number(a.trainId !== undefined) - Number(b.trainId !== undefined))
  for (const job of open) {
    if (!isRetrievable(state, job)) continue
    if (Object.values(state.ascJobs).some((j) => j.kind === 'rehandle' && j.containerId === job.containerId)) continue
    const pad = freePadFor(ctx, job)
    if (!pad && land) continue // the pad rule depends on the truck (`freePadFor`)
    if (!pad) return undefined // every pad is busy: all retrievals wait (jobs stay in claim order)
    const before = job.wtpPadId
    job.wtpPadId = pad
    if (!can || can(job)) return job
    job.wtpPadId = before
  }
  return undefined
}

/**
 * The block's jobs that can start now, in priority order: stacking jobs (oldest claim first), rehandles, truck picks,
 * then the next pad retrieval. The first is what a single-ASC block works on next; a twin block takes the first one an
 * idle ASC can serve (a pad job the waterside ASC is in the way of does not hold up the landside ASC's truck work).
 */
function candidateJobs(ctx: EngineContext, blockId: string, can?: (j: AscJob) => boolean): AscJob[] {
  const { state } = ctx
  const stacks = Object.values(state.ascJobs)
    .filter((j) => j.kind === undefined && j.blockId === blockId && j.ascId === null && j.cleared && j.claimSeq !== null)
    .sort((a, b) => (a.claimSeq as number) - (b.claimSeq as number))
    .filter((j) => !blockedByOlderClaim(state, j))
  const rehandles = Object.values(state.ascJobs).filter(
    (j) => j.kind === 'rehandle' && j.blockId === blockId && j.ascId === null && j.targetSlotId && !blockedByOlderClaim(state, j),
  )
  const pad = nextPadRetrieval(ctx, blockId, false, can)
  const landPick = nextPadRetrieval(ctx, blockId, true, can)
  // #577: a box on a landside pad holds no truck up, so it waits for a box a truck waits for while the block has pads to spare
  const padsToSpare = landPick?.truckId !== undefined && freeLandPads(ctx, blockId).length > 1
  const first = padsToSpare ? [...stacks.filter((j) => !j.landPad), landPick as AscJob, ...stacks.filter((j) => j.landPad)] : stacks
  return [...first, ...rehandles, ...readyTruckPicks(state, blockId), ...(landPick && !padsToSpare ? [landPick] : []), ...(pad ? [pad] : []), ...earlyTruckPicks(ctx, blockId)]
}

/**
 * Give the block's open box to an idle ASC. One ASC: it takes the box. Two
 * ASCs: the ascDispatch decision point picks (one request per block at a time).
 */
export function maybeDispatchAsc(ctx: EngineContext, blockId: string): void {
  const { state } = ctx
  const ascs = ascsOfBlock(state, blockId)
  const idle = ascs.filter((a) => a.status === 'idle' && !outOfService(state, a.id))
  if (idle.length === 0) return
  pumpRehandle(ctx, blockId)
  if (ascs.length === 1) {
    const next = candidateJobs(ctx, blockId)[0]
    if (!next) return
    if (isEarly(state, next)) {
      // TT-R17: a retrieval ahead of the truck is the strategy's call, even with one ASC
      if (next.dispatch !== 'asked' && planJob(ctx, idle[0], next) !== null) requestDispatch(ctx, next, ascs, idle)
      return
    }
    startJob(ctx, idle[0], next, planJob(ctx, idle[0], next) as JobPlan)
    return
  }
  if (Object.values(state.ascJobs).some((j) => j.blockId === blockId && j.dispatch === 'asked')) return
  if (ascs.some((a) => outOfService(state, a.id))) {
    // #664: the stopped crane cannot step aside, so look past what its partner cannot reach; nothing in reach = wait for a change
    const can = (j: AscJob): boolean => idle.some((a) => planJob(ctx, a, j) !== null)
    const job = candidateJobs(ctx, blockId, can).find(can)
    if (job) requestDispatch(ctx, job, ascs, idle)
    return
  }
  const jobs = candidateJobs(ctx, blockId)
  if (jobs.length === 0) return
  // with trucks, the landside ASC may have work the waterside ASC's pad job cannot start yet: take the first job an idle ASC can serve
  const job = (state.subsystems.landside !== 'off' ? jobs.find((j) => idle.some((a) => planJob(ctx, a, j) !== null)) : undefined) ?? jobs[0]
  requestDispatch(ctx, job, ascs, idle)
}

function requestDispatch(ctx: EngineContext, job: AscJob, ascs: AscState[], idle: AscState[]): void {
  const { state } = ctx
  const block = blockOf(ctx, job.blockId)
  const stall = isTruckJob(job) ? stallOf(ctx, job.stallId as string) : null
  const pad = blockPadPlace(ctx.config, job.wtpPadId)
  if (!pad && !stall && job.kind !== 'rehandle') throw new Error(`Unknown WTP pad ${job.wtpPadId}`)
  const cell = job.yardSlotId ? parseYardSlotId(job.yardSlotId) : { bay: 1, row: 1, tier: 1 }
  const span = boxSpan(state.containers[job.containerId].size)
  const sideOf = (a: AscState) => (ascIndexOf(a.id) === 1 ? 'waterside' : 'landside') as 'waterside' | 'landside'
  job.dispatch = 'asked'
  ctx.requestDecision(
    'ascDispatch',
    {
      blockId: job.blockId,
      job: {
        jobId: job.id,
        containerId: job.containerId,
        kind: stall || job.landPad ? 'transfer' : (job.kind ?? 'wtp'),
        ...(stall ? { stallId: stall.id } : {}),
        ...(isEarly(state, job) ? { early: true as const } : {}),
        wtpPadId: job.wtpPadId,
        yardSlotId: job.yardSlotId ?? '',
        padZ: stall?.z ?? pad?.z ?? slotZ(block, cell.bay, span),
        slotZ: slotZ(block, cell.bay, span),
      },
      candidates: idle.map((a) => {
        const plan = planJob(ctx, a, job)
        const kpi = ascKpi(state, a.id)
        return {
          ascId: a.id,
          side: sideOf(a),
          gantryZ: a.gantryZ,
          jobs: kpi.jobs,
          busyS: Math.round((kpi.busyS ?? 0) * 1000) / 1000,
          canServe: plan !== null,
          needsYield: plan?.yield != null,
        }
      }),
      ascs: ascs.map((a) => ({ ascId: a.id, side: sideOf(a), status: a.status, gantryZ: a.gantryZ })),
      minSeparationM: ASC_MIN_SEPARATION_M,
    },
    { equipment: idle.map((a) => a.id), jobs: [job.id], containers: [job.containerId] },
  )
}

/** The TOS named an ASC for the box: start the cycle if that ASC can still serve it. */
export function resolveDispatch(ctx: EngineContext, jobId: string, ascId: string | null): void {
  const { state } = ctx
  const job = state.ascJobs[jobId]
  if (!job) return
  delete job.dispatch
  if (ascId === null) return // left open; asked again when the block changes
  const asc = state.ascs[ascId]
  if (!asc || asc.blockId !== job.blockId) throw new Error(`ascDispatch handler returned ${ascId}, which is not an ASC of block ${job.blockId}`)
  if (asc.status !== 'idle' || outOfService(state, asc.id) || job.ascId !== null) {
    maybeDispatchAsc(ctx, job.blockId) // the reply was stale (keep-running latency)
    return
  }
  if (job.kind === 'retrieve' && isTruckJob(job)) {
    // the reply may be late: the box may have been rehandled or the chassis may be taken
    if (!isRetrievable(state, job) || !(truckReadyForPick(state, job) || (preRetrievalOn(ctx.config) && earlyPickReady(state, job)))) {
      maybeDispatchAsc(ctx, job.blockId) // the job is no longer a candidate: the idle ASC must look at the block's other work
      return
    }
  } else if (job.kind === 'retrieve') {
    // the reply may be late (keep-running latency): the pad or the stack may have changed meanwhile
    if (!isRetrievable(state, job) || !isPlaceFree(state.wtpPads, job.wtpPadId)) {
      const again = freePadFor(ctx, job)
      if (!isRetrievable(state, job) || !again) {
        // e.g. a rehandle target claimed on top of the box at the same instant: without this the idle ASCs would never look at the block again
        maybeDispatchAsc(ctx, job.blockId)
        return
      }
      job.wtpPadId = again
    }
  }
  if (job.kind === 'retrieve' && job.landPad && !landPickReady(ctx, job)) {
    maybeDispatchAsc(ctx, job.blockId)
    return
  }
  const plan = planJob(ctx, asc, job)
  if (!plan) {
    // cannot serve it now (the other ASC is busy in the way); asked again later. #664: a stopped one may be in the way for long, so look for other work
    if (state.ascOutage && outOfService(state, state.ascOutage.ascId) && state.ascOutage.blockId === job.blockId) maybeDispatchAsc(ctx, job.blockId)
    return
  }
  startJob(ctx, asc, job, plan)
  maybeDispatchAsc(ctx, job.blockId)
}


/** A yard crane's stop as it stands (#664). The partner's reach and the blocked boxes are only there while the crane stands still. */
export interface AscOutageView extends AscOutage {
  partnerId: string
  /** Gantry positions (Z, m) the partner can get to, or null when it has no room at all. */
  partnerReach: { fromZ: number; toZ: number } | null
  /** The bays it can work from there, or null when there is none. */
  partnerBays: { from: number; to: number } | null
  /** Jobs of the block no crane works on yet: those the partner could start now, and those the stopped crane is in the way of. */
  reachable: string[]
  blocked: string[]
}

/** Reads only: the same plan the dispatch makes, on copies. */
export function ascOutageView(read: Pick<EngineContext, 'state' | 'config'>): AscOutageView | null {
  const ctx = read as EngineContext // planning a job uses nothing else of it
  const { state } = ctx
  const o = state.ascOutage
  if (!o) return null
  const stopped = state.ascs[o.ascId]
  const partner = ascsOfBlock(state, o.blockId).find((a) => a.id !== o.ascId) as AscState
  const view: AscOutageView = { ...o, partnerId: partner.id, partnerReach: null, partnerBays: null, reachable: [], blocked: [] }
  if (o.stoppedAt === null || o.repairedAt !== null) return view
  const block = blockOf(ctx, o.blockId)
  // whole rail segments are reserved around a crane, so the nearest place is found by trying
  const held = new Set(parkWindows(block, stopped.gantryZ, 0).map((w) => w.zone))
  const clear = (z: number) => parkWindows(block, z, 0).every((w) => !held.has(w.zone))
  const landside = ascIndexOf(partner.id) > ascIndexOf(stopped.id)
  const end = landside ? railEndZ(block) : railStartZ(block)
  let z = stopped.gantryZ
  while ((landside ? z <= end : z >= end) && !clear(z)) z += landside ? 1 : -1
  if (landside ? z <= end : z >= end) view.partnerReach = landside ? { fromZ: z, toZ: end } : { fromZ: end, toZ: z }
  const reach = view.partnerReach
  const bays = reach ? Array.from({ length: block.bays }, (_, i) => i + 1).filter((b) => slotZ(block, b, 1) >= reach.fromZ && slotZ(block, b, 1) <= reach.toZ) : []
  if (bays.length > 0) view.partnerBays = { from: bays[0], to: bays[bays.length - 1] }
  if (partner.status !== 'idle') return view // what it could start depends on where it ends up
  for (const job of Object.values(state.ascJobs)) {
    if (job.blockId !== o.blockId || job.ascId !== null || !isReady(ctx, job)) continue
    const pad = job.kind === 'retrieve' && !isTruckJob(job) ? freePadFor(ctx, job) : job.wtpPadId
    if (pad === null) continue
    ;(planJob(ctx, partner, { ...job, wtpPadId: pad }) ? view.reachable : view.blocked).push(job.id)
  }
  return view
}

/** Nothing but a crane is missing: the rules of `candidateJobs` for one job. */
function isReady(ctx: EngineContext, job: AscJob): boolean {
  const { state } = ctx
  if (job.kind === undefined) return job.cleared && job.claimSeq !== null && !blockedByOlderClaim(state, job)
  if (job.kind === 'rehandle') return Boolean(job.targetSlotId) && !blockedByOlderClaim(state, job)
  if (!isRetrievable(state, job) || Object.values(state.ascJobs).some((r) => r.kind === 'rehandle' && r.containerId === job.containerId)) return false
  return isTruckJob(job) ? truckReadyForPick(state, job) : !job.landPad || landPickReady(ctx, job)
}
