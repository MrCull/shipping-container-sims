/**
 * Land-side shuttle carriers (#577, `landside.handover`): they run boxes between the trucks in the handover area beside the
 * gate and the ground pads at the landside end of the blocks, so trucks never drive to a block and ASCs never work a truck.
 *
 * A truck's drop: TruckAtStall (it stands in its place) → landCarrierDispatch decision (carrier, box and pad) →
 *   LandCarrierAssigned → LandCarrierLocking → LandCarrierPicked (custody truck → carrier) → LandCarrierCleared (off the
 *   trailer) → LandCarrierLowering → LandCarrierDropped (custody carrier → pad): an ordinary stacking job for the ASC,
 *   which may start once the carrier has cleared the pad.
 * A truck's pick: the ASC brings the box to a landside pad (`AscDroppedAtWtp`), the carrier takes it from there onto the
 *   truck. The digging starts once the truck is through the gate; the box comes out once it has a place.
 *
 * A trip is planned whole and reserves its road (`engine/landCarrierGraph.ts`), so carriers never meet. The trip ends where
 * the box goes; the next trip (a job or the way back to the parking spot) says when the carrier is clear of it.
 *
 * Modes follow the landside: real (kinematics) and instant (same events, zero durations).
 */
import type { EngineContext, ReactorMap } from '../context'
import type { LandCarrierJobOption, LandPadOption } from '../decisions/types'
import type { EventOf, LandCarrierPhasePayload } from '../events'
import type { AxisProfile } from '../kinematics'
import { CARRIER_CLEAR_M, HANDOVER_ID, isRowPlaceId, landCarrierDistance, landCarrierGraphOf, landCarrierRoute, type LandCarrierGraph } from '../landCarrierGraph'
import { earliestStart, reserve } from '../reservations'
import type { AscJob, GateAreaState, LandCarrierPlannedEvent, LandCarrierState, LandCarrierStatus, LandJob, RailState, SimState, TruckState } from '../state'
import { isPlaceFree } from '../twinPositions'
import { fillFor, TRUCK_DECK_M } from '../yardLayout'
import { DEFAULT_SHC_KINEMATICS } from '../../scenario/builder'
import { maybeDispatchAsc, pumpAllocation } from './asc'
import { landsideRoomFor, legDone, truckPlaceCleared } from './landside'
import { pumpRail, trainSpareS } from './trains'
import { cornerOf, TripBuilder, waypoints } from './shc'

type PlannedType = LandCarrierPlannedEvent['type']

const STATUS_AFTER: Record<PlannedType, LandCarrierStatus | null> = {
  LandCarrierLocking: 'locking',
  LandCarrierPicked: 'routing-loaded',
  LandCarrierCleared: null,
  LandCarrierLowering: 'lowering',
  LandCarrierDropped: 'available',
  LandCarrierParked: 'parked',
}

/** [A] Box bottom above the ground while a carrier drives over a trailer with it (m): the deck plus the twist-lock cones. */
const OVER_DECK_M = TRUCK_DECK_M + 0.3

const gateArea = (state: SimState): GateAreaState | undefined => state.landside?.gateArea
const graphOf = (ctx: EngineContext): LandCarrierGraph => landCarrierGraphOf(ctx.config) as LandCarrierGraph
const kinematics = (ctx: EngineContext) => ctx.config.kinematics.shc ?? DEFAULT_SHC_KINEMATICS

/** The ground pads of `blockId` at its landside end that a box may be put on now. */
export function freeLandPads(ctx: EngineContext, blockId: string): string[] {
  return graphOf(ctx).pads.filter((p) => p.blockId === blockId && isPlaceFree(ctx.state.wtpPads, p.id)).map((p) => p.id)
}

/** A box is on its way to or stands in the block, brought by a carrier, and has no stacking job yet: it still needs room there. */
export function incomingLandBoxes(state: SimState, blockId: string): string[] {
  const area = gateArea(state)
  if (!area) return []
  return Object.values(area.jobs).flatMap((j) => (j.kind === 'drop' && j.padId !== null && state.wtpPads[j.padId].blockId === blockId ? [j.containerId] : []))
}

// ── work ────────────────────────────────────────────────────────────────────

function addJob(state: SimState, job: Omit<LandJob, 'id' | 'placeId' | 'carrierId' | 'picked'> & { placeId?: string }): void {
  const area = gateArea(state) as GateAreaState
  const id = `L${++area.nextJob}`
  area.jobs[id] = { id, ...job, placeId: job.placeId ?? null, carrierId: null, picked: false }
}

/** The truck stands in its place: its drops become carrier work (its picks do when the ASC has put them on a landside pad). */
export function startHandover(ctx: EngineContext, truck: TruckState): void {
  for (const leg of truck.legs) if (leg.kind === 'drop') addJob(ctx.state, { kind: 'drop', truckId: truck.id, containerId: leg.containerId, padId: null })
  pumpLandCarriers(ctx)
}

/** #564: a train's box stands in the row beside the track (`drop`: to a block), or on a landside pad for its place in the row (`pick`). */
export function addTrainJob(ctx: EngineContext, job: { kind: 'drop' | 'pick'; trainId: string; containerId: string; padId: string | null; placeId: string }): void {
  addJob(ctx.state, { ...job, truckId: null, readyAt: ctx.state.now })
}

/** A carrier stands on, or is still driving off, the place. */
export const placeBusy = (state: SimState, placeId: string): boolean => Object.values(gateArea(state)?.carriers ?? {}).some((c) => c.standingAt === placeId)

/** The open jobs that can start now, with their choices. */
function openJobs(ctx: EngineContext, idle: LandCarrierState[]): LandCarrierJobOption[] {
  const { state } = ctx
  const graph = graphOf(ctx)
  const out: LandCarrierJobOption[] = []
  for (const job of Object.values((gateArea(state) as GateAreaState).jobs)) {
    if (job.carrierId !== null) continue
    const truck = job.truckId === null ? null : state.trucks[job.truckId]
    const placeId = truck ? truck.stallId : job.placeId
    if (placeId === null || truck?.atStallAt === null) continue
    const placeNode = graph.nodeOf[placeId]
    let pads: LandPadOption[]
    if (job.kind === 'pick') {
      // the trailer must be empty and no other carrier over it
      if (truck && (truck.carrying !== null || truck.legs.some((l) => l.kind === 'drop' && !l.done) || placeBusy(state, placeId))) continue
      const pad = state.wtpPads[job.padId as string]
      pads = [{ padId: pad.id, blockId: pad.blockId, distanceM: landCarrierDistance(graph, graph.nodeOf[pad.id], placeNode) }]
    } else {
      const box = state.containers[job.containerId]
      const room = new Map<string, boolean>()
      const takes = (blockId: string): boolean => {
        let ok = room.get(blockId)
        if (ok === undefined) room.set(blockId, (ok = landsideRoomFor(ctx, blockId, box)))
        return ok
      }
      pads = graph.pads
        // a train's box never takes the last free pad of a block: a truck may need it
        .filter((p) => isPlaceFree(state.wtpPads, p.id) && (truck !== null || freeLandPads(ctx, p.blockId).length > 1) && takes(p.blockId))
        .map((p) => ({ padId: p.id, blockId: p.blockId, distanceM: landCarrierDistance(graph, placeNode, graph.nodeOf[p.id]), ...(box.reefer && state.yardBlocks[p.blockId].reeferRacks ? { fill: fillFor(state.yardBlocks[p.blockId], true) } : {}) }))
      if (pads.length === 0) continue
    }
    const from = job.kind === 'pick' ? graph.nodeOf[job.padId as string] : placeNode
    out.push({
      jobId: job.id,
      kind: job.kind,
      truckId: job.truckId,
      ...(job.trainId === undefined ? {} : { train: { trainId: job.trainId, spareS: Math.round(trainSpareS(ctx, job.trainId)) } }),
      containerId: job.containerId,
      size: state.containers[job.containerId].size,
      placeId,
      waitedS: Math.round((state.now - (truck ? (truck.atStallAt as number) : (job.readyAt as number))) * 1000) / 1000,
      pads,
      emptyM: Object.fromEntries(idle.map((c) => [c.id, landCarrierDistance(graph, c.nodeId, from)])),
    })
  }
  return out
}

const isIdle = (c: LandCarrierState): boolean => c.status === 'parked' || c.status === 'available'

/** Ask landCarrierDispatch when a carrier is idle and a box can move (one request at a time); a carrier left without work drives back to its parking spot. */
export function pumpLandCarriers(ctx: EngineContext): void {
  const { state } = ctx
  const area = gateArea(state)
  if (!area || area.asking) return
  const idle = Object.values(area.carriers).filter(isIdle)
  if (idle.length === 0) return
  const jobs = openJobs(ctx, idle)
  if (jobs.length === 0) {
    for (const c of idle) if (c.status === 'available') goPark(ctx, c)
    return
  }
  area.asking = true
  const padsInUse: Record<string, number> = {}
  for (const p of graphOf(ctx).pads) padsInUse[p.blockId] = (padsInUse[p.blockId] ?? 0) + (isPlaceFree(state.wtpPads, p.id) ? 0 : 1)
  ctx.requestDecision(
    'landCarrierDispatch',
    {
      carriers: idle.map((c) => c.id),
      jobs,
      blockFill: Object.fromEntries(Object.values(state.yardBlocks).map((y) => [y.id, fillFor(y, false)])),
      padsInUse,
    },
    { equipment: idle.map((c) => c.id), jobs: jobs.map((j) => j.jobId), containers: jobs.map((j) => j.containerId) },
  )
}

// ── trips ───────────────────────────────────────────────────────────────────

function install(carrier: LandCarrierState, trip: TripBuilder<PlannedType>, start: number): void {
  const segments = trip.segments.map((s) => ({ ...s, t0: s.t0 + start, t1: s.t1 + start }))
  carrier.motion = segments
  let prevAt = -Infinity
  carrier.plan = [...trip.marks]
    .sort((a, b) => a.at - b.at)
    .map((m) => {
      const at = m.at + start
      const mine = segments.filter((s) => s.t1 <= at + 1e-9 && s.t1 > prevAt + 1e-9)
      prevAt = at
      return { type: m.type, at, segments: mine }
    })
  carrier.lift = trip.lift
}

function newTrip(ctx: EngineContext, carrier: LandCarrierState): TripBuilder<PlannedType> {
  const graph = graphOf(ctx)
  const trip = new TripBuilder<PlannedType>(graph, carrier.id, waypoints(graph, [carrier.nodeId])[0], ctx.state.subsystems.landside === 'instant', cornerOf(ctx))
  trip.lift = carrier.lift
  return trip
}

/** Drive from the last node to `to`; says when the carrier is clear of the place it leaves (`clears`). Returns the distance (m). */
function drive(ctx: EngineContext, trip: TripBuilder<PlannedType>, from: string, to: string, profile: AxisProfile, clears: boolean): number {
  const graph = graphOf(ctx)
  const s0 = trip.s
  trip.driveThrough(waypoints(graph, landCarrierRoute(graph, from, to)).slice(1), profile)
  if (clears) trip.marks.push({ type: 'LandCarrierCleared', at: trip.timeAt(Math.min(trip.s, s0 + CARRIER_CLEAR_M)) })
  return trip.s - s0
}

function assign(ctx: EngineContext, carrier: LandCarrierState, job: LandJob, padId: string): void {
  const { state } = ctx
  const graph = graphOf(ctx)
  const k = kinematics(ctx)
  const placeId = job.truckId === null ? (job.placeId as string) : (state.trucks[job.truckId].stallId as string)
  /** Spreader height at the place: a trailer's deck, or the ground in the row beside the track. */
  const placeM = job.truckId === null ? 0 : TRUCK_DECK_M
  const drop = job.kind === 'drop'
  const from = graph.nodeOf[drop ? placeId : padId]
  const to = graph.nodeOf[drop ? padId : placeId]
  const trip = newTrip(ctx, carrier)
  // over a trailer the spreader stays above the box on it, over a pad above the box on the ground
  if (drop || placeM === 0) trip.liftTo(OVER_DECK_M, k.lift)
  const emptyM = carrier.nodeId === from ? 0 : drive(ctx, trip, carrier.nodeId, from, k.driveEmpty, carrier.standingAt !== null)
  trip.mark('LandCarrierLocking')
  trip.liftTo(drop ? placeM : 0, k.lift)
  trip.dwell(k.lockS)
  trip.mark('LandCarrierPicked')
  trip.liftTo(OVER_DECK_M, k.lift)
  const loadedM = drive(ctx, trip, from, to, k.driveLoaded, true)
  trip.mark('LandCarrierLowering')
  trip.liftTo(drop ? 0 : placeM, k.lift)
  trip.dwell(k.unlockS)
  trip.mark('LandCarrierDropped')
  // the row is a way through: no carrier waits in it, so the trip goes on to the parking spot
  const onM = !drop && placeM === 0 ? parkAfter(ctx, trip, to, graph.parkingNode[carrier.id]) : 0

  job.carrierId = carrier.id
  job.padId = padId
  job.placeId = placeId
  carrier.jobId = job.id
  if (drop) state.wtpPads[padId].claimedBy = carrier.id
  const windows = trip.windows()
  const start = earliestStart(state, windows, state.now)
  const reservations = reserve(state, carrier.id, windows, start)
  install(carrier, trip, start)
  carrier.nodeId = onM > 0 ? graph.parkingNode[carrier.id] : to
  carrier.status = 'routing-empty'
  const kpi = state.kpis.landside?.carriers?.[carrier.id]
  if (kpi) {
    kpi.jobs++
    kpi.emptyDistanceM += emptyM + onM
    kpi.loadedDistanceM += loadedM
    kpi.busyS += trip.t
    kpi.reservationWaitS += start - state.now
  }
  ctx.schedule('LandCarrierAssigned', state.now, { equipment: [carrier.id, ...(job.truckId === null ? [] : [job.truckId])], containers: [job.containerId], jobs: [job.id] }, {
    carrierId: carrier.id,
    jobId: job.id,
    kind: job.kind,
    truckId: job.truckId,
    containerId: job.containerId,
    placeId,
    padId,
    departAt: start,
    distanceM: Math.round(trip.s * 1000) / 1000,
    reservations,
  })
}

/** Drive on to the parking spot after a box has been set down in the row. Returns the distance (m). */
function parkAfter(ctx: EngineContext, trip: TripBuilder<PlannedType>, from: string, to: string): number {
  const k = kinematics(ctx)
  trip.liftTo(OVER_DECK_M, k.lift)
  const m = drive(ctx, trip, from, to, k.driveEmpty, true)
  trip.liftTo(0, k.lift)
  trip.mark('LandCarrierParked')
  return m
}

function goPark(ctx: EngineContext, carrier: LandCarrierState): void {
  const { state } = ctx
  const target = graphOf(ctx).parkingNode[carrier.id]
  const k = kinematics(ctx)
  const trip = newTrip(ctx, carrier)
  if (carrier.lift > 0) trip.liftTo(OVER_DECK_M, k.lift)
  const emptyM = drive(ctx, trip, carrier.nodeId, target, k.driveEmpty, carrier.standingAt !== null)
  trip.liftTo(0, k.lift)
  trip.mark('LandCarrierParked')
  const windows = trip.windows()
  const start = earliestStart(state, windows, state.now)
  const reservations = reserve(state, carrier.id, windows, start)
  install(carrier, trip, start)
  carrier.nodeId = target
  carrier.status = 'returning'
  const kpi = state.kpis.landside?.carriers?.[carrier.id]
  if (kpi) {
    kpi.emptyDistanceM += emptyM
    kpi.reservationWaitS += start - state.now
  }
  ctx.schedule('LandCarrierReturning', state.now, { equipment: [carrier.id] }, { carrierId: carrier.id, departAt: start, reservations })
}

function scheduleNext(ctx: EngineContext, carrier: LandCarrierState): void {
  const next = carrier.plan[0]
  if (!next) return
  if (next.type === 'LandCarrierParked') {
    ctx.schedule(next.type, next.at, { equipment: [carrier.id] }, { carrierId: carrier.id, nodeId: carrier.nodeId, segments: next.segments })
    return
  }
  const job = carrier.jobId ? (gateArea(ctx.state) as GateAreaState).jobs[carrier.jobId] : null
  if (next.type === 'LandCarrierCleared') {
    // the place it stood at before this trip, or, box in hand, the one it lifted the box from
    const placeId = carrier.standingAt as string
    ctx.schedule(next.type, next.at, { equipment: [carrier.id] }, { carrierId: carrier.id, placeId, segments: next.segments })
    return
  }
  if (!job) throw new Error(`${carrier.id}: ${next.type} without a job`)
  const base: LandCarrierPhasePayload = { carrierId: carrier.id, jobId: job.id, truckId: job.truckId, containerId: job.containerId, segments: next.segments }
  const subjects = { equipment: job.truckId === null ? [carrier.id] : [carrier.id, job.truckId], containers: [job.containerId], jobs: [job.id] }
  const placeId = job.placeId as string
  const padId = job.padId as string
  if (next.type === 'LandCarrierPicked') ctx.schedule(next.type, next.at, subjects, { ...base, from: job.kind === 'drop' ? placeId : padId })
  else if (next.type === 'LandCarrierDropped') ctx.schedule(next.type, next.at, subjects, { ...base, to: job.kind === 'drop' ? padId : placeId })
  else ctx.schedule(next.type, next.at, subjects, base)
}

/** Common phase handling: pop the plan, set the status; `after` runs before the next phase is scheduled. */
function advance<K extends PlannedType>(ctx: EngineContext, e: EventOf<K>, after?: (carrier: LandCarrierState) => void): LandCarrierState {
  const carrier = (gateArea(ctx.state) as GateAreaState).carriers[e.payload.carrierId]
  const head = carrier.plan.shift()
  if (head?.type !== e.type) throw new Error(`${carrier.id}: unexpected ${e.type} (planned ${head?.type ?? 'nothing'})`)
  carrier.status = STATUS_AFTER[e.type as PlannedType] ?? carrier.status
  after?.(carrier)
  scheduleNext(ctx, carrier)
  return carrier
}

function trainBoxTaken(state: SimState, trainId: string, containerId: string): void {
  const box = (state.rail as RailState).trains[trainId].boxes[containerId]
  box.stage = 'moving'
  if (box.way === 'in') box.rowPlaceId = null
}

/** The stacking job of a box a carrier has put on a landside pad; the ASC may take it once the carrier is clear. */
function stackFromPad(ctx: EngineContext, job: LandJob, vesselId: string): void {
  const { state } = ctx
  const pad = state.wtpPads[job.padId as string]
  const asc: AscJob = {
    id: `A${++state.nextAscJob}`,
    blockId: pad.blockId,
    containerId: job.containerId,
    wtpPadId: pad.id,
    vesselId,
    allocation: 'waiting',
    yardSlotId: null,
    claimSeq: null,
    cleared: false,
    ascId: null,
    landPad: true,
  }
  state.ascJobs[asc.id] = asc
  pumpAllocation(ctx, pad.blockId)
}

export const landCarrierReactors: ReactorMap = {
  DecisionResolved: (e, ctx) => {
    if (e.payload.decisionPoint !== 'landCarrierDispatch') return
    const area = gateArea(ctx.state) as GateAreaState
    area.asking = false
    const { request, reply } = e.payload
    if (reply.assignment === null) {
      for (const c of Object.values(area.carriers)) if (c.status === 'available') goPark(ctx, c)
      return
    }
    const { carrierId, jobId, padId } = reply.assignment
    const asked = request.jobs.find((j) => j.jobId === jobId)
    if (!request.carriers.includes(carrierId) || !asked?.pads.some((p) => p.padId === padId))
      throw new Error(`landCarrierDispatch handler returned ${carrierId}, ${jobId}, ${padId}, which is not one of the choices it was given`)
    const carrier = area.carriers[carrierId]
    // the reply may be late (keep-running latency): look again when the choice is gone
    const still = isIdle(carrier) && openJobs(ctx, [carrier]).find((j) => j.jobId === jobId)?.pads.some((p) => p.padId === padId)
    if (still) assign(ctx, carrier, area.jobs[jobId], padId)
    pumpLandCarriers(ctx)
  },

  LandCarrierAssigned: (e, ctx) => scheduleNext(ctx, (gateArea(ctx.state) as GateAreaState).carriers[e.payload.carrierId]),
  LandCarrierReturning: (e, ctx) => scheduleNext(ctx, (gateArea(ctx.state) as GateAreaState).carriers[e.payload.carrierId]),

  LandCarrierLocking: (e, ctx) => {
    advance(ctx, e)
  },

  LandCarrierPicked: (e, ctx) => {
    const { state } = ctx
    const { containerId, from, jobId, truckId } = e.payload
    const job = (gateArea(state) as GateAreaState).jobs[jobId]
    const truck = truckId === null ? null : state.trucks[truckId]
    const onTruck = job.kind === 'drop' ? truck : null
    const found = onTruck ? onTruck.carrying : state.wtpPads[from].containerId
    if (found !== containerId) throw new Error(`${e.payload.carrierId}: box ${containerId} is not at ${from} (found ${found ?? 'nothing'})`)
    job.picked = true
    if (onTruck) onTruck.carrying = null
    else state.wtpPads[from].containerId = null
    advance(ctx, e, (carrier) => {
      carrier.carrying = containerId
      carrier.standingAt = from
    })
    ctx.transferCustody(containerId, { kind: 'shc', id: e.payload.carrierId })
    if (job.trainId !== undefined) trainBoxTaken(state, job.trainId, containerId)
    if (onTruck) legDone(ctx, truckId as string, containerId)
    else if (isRowPlaceId(from)) pumpRail(ctx) // a place in the row is free
    else {
      maybeDispatchAsc(ctx, state.wtpPads[from].blockId) // a landside pad is free: the ASC may bring the next box
      pumpLandCarriers(ctx)
    }
  },

  LandCarrierCleared: (e, ctx) => {
    const { state } = ctx
    const { placeId } = e.payload
    advance(ctx, e, (carrier) => {
      carrier.standingAt = null
    })
    const pad = state.wtpPads[placeId]
    if (!pad) {
      truckPlaceCleared(ctx, placeId)
      pumpLandCarriers(ctx) // the truck's pick may come now
      return
    }
    if (isRowPlaceId(placeId)) return
    for (const j of Object.values(state.ascJobs)) if (j.landPad && j.wtpPadId === placeId && j.kind === undefined) j.cleared = true
    maybeDispatchAsc(ctx, pad.blockId)
  },

  LandCarrierLowering: (e, ctx) => {
    advance(ctx, e)
  },

  LandCarrierDropped: (e, ctx) => {
    const { state } = ctx
    const { containerId, to, jobId, truckId, carrierId } = e.payload
    const area = gateArea(state) as GateAreaState
    const job = area.jobs[jobId]
    advance(ctx, e, (carrier) => {
      carrier.carrying = null
      carrier.jobId = null
      carrier.standingAt = to
      if (isRowPlaceId(to)) carrier.status = 'returning'
    })
    delete area.jobs[jobId]
    if (job.kind === 'drop') {
      const pad = state.wtpPads[to]
      pad.containerId = containerId
      if (pad.claimedBy === carrierId) pad.claimedBy = null
      ctx.transferCustody(containerId, { kind: 'wtpPad', id: to })
      stackFromPad(ctx, job, state.containers[containerId].vesselId)
    } else if (truckId === null) {
      const place = state.wtpPads[to]
      place.containerId = containerId
      place.claimedBy = null
      ctx.transferCustody(containerId, { kind: 'wtpPad', id: to })
      ;(state.rail as RailState).trains[job.trainId as string].boxes[containerId].stage = 'row'
      pumpRail(ctx)
    } else {
      state.trucks[truckId].carrying = containerId
      ctx.transferCustody(containerId, { kind: 'truck', id: truckId })
      legDone(ctx, truckId, containerId)
    }
    pumpLandCarriers(ctx)
  },

  LandCarrierParked: (e, ctx) => {
    advance(ctx, e)
    pumpLandCarriers(ctx)
  },

  /** The ASC has put a truck's box on a landside pad: a carrier may take it to the truck. */
  AscDroppedAtWtp: (e, ctx) => {
    const { state } = ctx
    const box = state.containers[e.payload.containerId]
    if (!gateArea(state) || !graphOf(ctx).nodeOf[e.payload.wtpPadId]) return
    const trainBox = state.rail && box.props.outbound.kind === 'rail' ? state.rail.trains[box.props.outbound.id as string]?.boxes[box.id] : undefined
    if (trainBox) {
      trainBox.stage = 'pad'
      addTrainJob(ctx, { kind: 'pick', trainId: box.props.outbound.id as string, containerId: box.id, padId: e.payload.wtpPadId, placeId: trainBox.rowPlaceId as string })
      pumpLandCarriers(ctx)
      return
    }
    if (box.truckClaim === undefined) return
    addJob(state, { kind: 'pick', truckId: box.truckClaim, containerId: box.id, padId: e.payload.wtpPadId })
    pumpLandCarriers(ctx)
  },

  /** A landside pad is free again: a drop may go there. */
  AscPicked: (e, ctx) => {
    if (gateArea(ctx.state) && graphOf(ctx).nodeOf[e.payload.wtpPadId]) pumpLandCarriers(ctx)
  },
}

export { HANDOVER_ID }
