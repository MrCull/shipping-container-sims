/**
 * Landside subsystem (TT-13): external trucks bring boxes into the terminal and
 * take them away.
 *
 * Arrivals: a non-homogeneous Poisson process driven by the hourly profile
 * (`config.landside.hourlyProfile`, trucks per clock hour) plus scripted
 * trucks. Each arrival (`TruckArrivalDue`) draws a transaction from the mix,
 * restricted to what the terminal can serve right now (demand consistency):
 *
 *   pickImport / pickEmpty  a box that stands in the yard and whose dwell has elapsed
 *   dropExport              a vessel inside its export window (default 1–5 days before ETA), or a ship calling after
 *                           the simulated day (`exportsForLaterCalls`, #525): the box is only stored in the yard
 *   dropEmpty               always possible; also the fallback when nothing else is
 *   dual                    drop an export and pick an import in one visit
 *
 * Truck turn (events in order):
 *   TruckArrived (the truck queues at the gate) → gateLaneAssignment decision →
 *   TruckGateStarted (drives to the kiosk of its lane) → TruckGateIn (processed) →
 *   transferStallSelection decision → TruckStallAssigned (trip planned, reserved) →
 *   TruckRoutingToStall → TruckReversingIntoStall (at the set-up point past the
 *   stall's junction: pause, then back in, #455) → TruckAtStall → the landside ASC
 *   works the chassis (asc.ts: AscPickedFromTruck / AscDroppedAtStall) →
 *   TruckInterchangeDone → TruckRoutingToExit (drives out forwards, outbound lane) →
 *   TruckGateOut → TruckDeparted.
 *
 * Trucks drive the landside road graph only (`engine/landsideGraph.ts`), never
 * the waterside lane graph; invariant `landside.segregation` checks it.
 *
 * Modes: real (kinematics), instant (same events, zero durations), off (no trucks).
 */
import type { EngineContext, ReactorMap } from '../context'
import type { EventOf, TruckLegInfo } from '../events'
import { positionAt, type AxisProfile, type CornerModel, type MotionSegment } from '../kinematics'
import {
  landsideGraphOf,
  landsideRoute,
  ROAD_HALF_WIDTH_M,
  stallReverseOf,
  TRUCK_FRONT_M,
  TRUCK_TURN_RADIUS_M,
  TRUCK_ZONE_CLEARANCE_M,
  type GateLaneLayout,
  type HoldingLayout,
  type LandsideGraph,
} from '../landsideGraph'
import { arrivalDrive, currentMotion, isAhead, moveUpDrive, restAt, type QueueDrive } from '../gateQueue'
import { earliestStart, mergeWindows, reserve, startFinder, type WindowSpec } from '../reservations'
import { nextRandom, streamSeedState } from '../rng'
import type {
  Appointment,
  CassetteTractorState,
  AscJob,
  CassetteTrip,
  ContainerState,
  LandsideKpiCounters,
  LandsideState,
  RailTractorState,
  SimState,
  TruckLeg,
  TruckPlannedEvent,
  TruckState, TruckScript,
  TruckStatus,
  VesselSlotState,
} from '../state'
import { indexVesselSlotAdded } from '../vesselSlotIndex'
import { occupancySlotCleared } from '../vesselOccupancy'
import { clearTruckStart, drawnTrip, type DrawnTrip } from '../truckClearance'
import { truckLoadOffsetM } from '../truckPath'
import { blockSpecsById, candidateSlots, fillFor, parseYardSlotId, reeferFields, reserveFields } from '../yardLayout'
import { notePlanChanged, stackSpansOf } from '../yardIndex'
import { withoutPendingPickups } from './ascStorage'
import { kpiClockOf, HOUR_S } from '../kpi/clock'
import { makeIso6346Id } from '../../scenario/iso6346'
import { LINE_OWNER_PREFIX } from '../../scenario/lines'
import { isReefer } from '../../scenario/reefer'
import { extraLoadCell, pickWeighted, POOL_VESSEL_ID } from '../../scenario/bayPlan'
import { byProfileStowage, loadStowageOf } from '../../scenario/loadBooking'
import { profileKey, profileOfContainer } from '../../scenario/loadProfile'
import { makeContainerState } from '../../scenario/containerFactory'
import { drawContainerProps } from '../../scenario/containerProps'
import { sampleDwell, typicalDwell } from '../../scenario/dwell'
import { compareKeys, loadSequenceKey } from '../../scenario/exportYard'
import type { ContainerSize, LandsideConfig, TruckTransactionKind, VesselConfig } from '../../scenario/types'
import { DEFAULT_LANDSIDE } from '../../scenario/builder'
import { vesselClass, vesselSlotId } from '../../scenario/vesselClasses'
import { robStackFloors } from '../../scenario/stackFloors'
import { appointmentWindowS, attendancePlan, driversStray, planAppointments, type JobSupply } from '../appointments'
import { maybeDispatchAsc, pumpAllocation } from './asc'
import { admittedPicksKeepRoom, rehandleRoomFor } from './rehandle'
import { TripBuilder, blockRoom, waypoints, type Waypoint } from './shc'
import { HANDOVER_ID } from '../landCarrierGraph'
import { LEAVE_CASSETTE_S, cassetteOf, leaveCassette, requestTractor } from './cassettes'
import { incomingLandBoxes, placeBusy, startHandover } from './landCarriers'

type PlannedType = TruckPlannedEvent['type']

const STATUS_AFTER: Record<PlannedType, TruckStatus | null> = {
  TruckGateIn: 'waiting-for-stall',
  TruckRoutingToHolding: 'routing-to-holding',
  TruckAtHolding: 'holding',
  TruckRoutingToStall: 'routing-to-stall',
  TruckReversingIntoStall: null,
  TruckAtStall: 'at-stall',
  TruckRoutingToExit: 'routing-to-exit',
  TruckGateOut: null,
  TruckDeparted: null,
  TruckRoutingToTrack: 'routing-to-track',
  TruckAtTrack: 'at-track',
}

/** [A] Seconds between 'a truck is in the queue' and its first move: none. A truck that leaves the stall waits for no one. */
const DEFAULT_DRIVE: AxisProfile = DEFAULT_LANDSIDE.drive as AxisProfile

export const landsideOf = (config: { landside?: LandsideConfig }): LandsideConfig => config.landside as LandsideConfig

const landside = (state: SimState): LandsideState => state.landside as LandsideState
const counters = (state: SimState): LandsideKpiCounters => state.kpis.landside as LandsideKpiCounters
/** [A] Trucks take corners at speed: radius and lateral acceleration of a tractor-trailer. */
const TRUCK_CORNER: CornerModel = { radiusM: TRUCK_TURN_RADIUS_M, lateralAccel: 1.5 }

const driveOf = (ctx: EngineContext): AxisProfile => ctx.config.landside?.drive ?? DEFAULT_DRIVE
const isInstant = (state: SimState): boolean => state.subsystems.landside === 'instant'
const r3 = (n: number) => Math.round(n * 1000) / 1000

/** Uniform [0, 1) from the landside's own RNG stream. */
export function landsideRandom(state: SimState): number {
  const ls = landside(state)
  const [value, next] = nextRandom(ls.rngState)
  ls.rngState = next
  return value
}

/** Truck serial id: T0001, T0002, … */
const truckId = (n: number) => `T${String(n).padStart(4, '0')}`

// ── arrival process ─────────────────────────────────────────────────────────

/** Next arrival of the hourly Poisson process after `t` (null when the profile never has a positive rate). */
export function nextPoissonArrival(ctx: EngineContext, t: number): number | null {
  const cfg = landsideOf(ctx.config)
  const clock = kpiClockOf(ctx.config)
  let cur = t
  for (let guard = 0; guard < 24 * 8; guard++) {
    const abs = clock.startTimeOfDayS + cur
    const hourIndex = Math.floor(abs / HOUR_S)
    const hourEnd = (hourIndex + 1) * HOUR_S - clock.startTimeOfDayS
    const rate = (cfg.hourlyProfile[((hourIndex % 24) + 24) % 24] ?? 0) / HOUR_S
    if (rate > 0) {
      const dt = -Math.log(1 - landsideRandom(ctx.state)) / rate
      if (cur + dt < hourEnd) return cur + dt
    }
    cur = hourEnd
  }
  return null
}

// ── demand ──────────────────────────────────────────────────────────────────

/** Boxes a truck may collect now: in a stack, dwell elapsed, not claimed. `full`: imports; else empties. */
export function eligiblePickups(state: SimState, full: boolean): ContainerState[] {
  const out: ContainerState[] = []
  scanPickups(state, full, (box) => {
    out.push(box)
    return false
  })
  return out.sort((a, b) => (a.id < b.id ? -1 : 1))
}

/** Whether any box is eligible for a pickup: `eligiblePickups(...).length > 0` without listing the yard (stops at the first). */
export function hasEligiblePickup(state: SimState, full: boolean): boolean {
  return scanPickups(state, full, () => true)
}

/** The slot's box when a truck may collect it now (dwell elapsed, unclaimed, in this very slot), else null. */
function pickupBox(state: SimState, slot: SimState['yardSlots'][string]): ContainerState | null {
  if (!slot.containerId) return null
  const box = state.containers[slot.containerId]
  if (box.pickupReadyAt === undefined || box.pickupReadyAt > state.now) return null
  if (box.truckClaim !== undefined || box.allocatedTo !== undefined || box.props.outbound.kind === 'rail') return null
  if (box.custody.kind !== 'yardSlot' || box.custody.id !== slot.id) return null
  return box
}

/** Visits the eligible boxes in slot order until `visit` returns true (then true). */
function scanPickups(state: SimState, full: boolean, visit: (box: ContainerState) => boolean): boolean {
  // for-in keeps Object.values' order without allocating an array of every yard slot per call
  for (const key in state.yardSlots) {
    const box = pickupBox(state, state.yardSlots[key])
    if (box && box.full === full && visit(box)) return true
  }
  return false
}

/** `hasEligiblePickup` for imports and empties in one pass over the yard (stops once both are found). */
export function hasEligiblePickups(state: SimState): { imports: boolean; empties: boolean } {
  let imports = false
  let empties = false
  for (const key in state.yardSlots) {
    const box = pickupBox(state, state.yardSlots[key])
    if (!box) continue
    if (box.full) imports = true
    else empties = true
    if (imports && empties) break
  }
  return { imports, empties }
}

/** An empty or warm-up yard start (TT-14): the boxes booked to the vessels are delivered by trucks. */
export const trucksDeliverBookings = (config: { yardStart?: { mode: string } }): boolean =>
  config.yardStart?.mode === 'empty' || config.yardStart?.mode === 'warmup'

/** Boxes booked to a vessel that no truck has delivered yet, in load sequence (empty start only). */
export function undeliveredBookings(ctx: EngineContext, vesselId: string): ContainerState[] {
  if (!trucksDeliverBookings(ctx.config)) return []
  const { state } = ctx
  const found: { key: number[]; box: ContainerState }[] = []
  for (const slot of Object.values(state.vesselSlots)) {
    if (slot.vesselId !== vesselId || !slot.plannedContainerId || (slot.containerId !== null && !slot.loadPurpose)) continue
    const box = state.containers[slot.plannedContainerId]
    if (box && box.custody.kind === 'external' && box.truckClaim === undefined) found.push({ key: loadSequenceKey(slot), box })
  }
  return found.sort((a, b) => compareKeys(a.key, b.key)).map((f) => f.box)
}

/** Whether a vessel's export window is open at time `t`; with an empty start it stays open once the vessel has arrived (its load waits for the trucks). */
function exportWindowOpen(ctx: EngineContext, v: VesselConfig, t: number): boolean {
  const { minBeforeEtaS, maxBeforeEtaS } = landsideOf(ctx.config).exportWindow
  const untilEta = v.arrivalS - t
  return untilEta <= maxBeforeEtaS && (untilEta >= minBeforeEtaS || (trucksDeliverBookings(ctx.config) && untilEta <= 0))
}

/** #525: trucks may bring exports for ships that call after the simulated day. */
const exportsForLaterCalls = (ctx: EngineContext): boolean => landsideOf(ctx.config).exportsForLaterCalls === true

/** [A] #525: moves per crane hour assumed when a booking counts on a box that is still aboard (a typical gross crane rate). */
const EXPECTED_MOVES_PER_STS_HOUR = 25

/**
 * What the bookings made now may count on later (#525): the boxes in the yard from the time each is ready, the boxes still
 * to be discharged from the time they are expected (a berth on arrival, the usual crane rate, the usual dwell) and the
 * vessels' export windows. A box that turns out later than expected leaves the truck the last resort, an empty.
 */
function jobSupply(ctx: EngineContext): JobSupply {
  const { state, config } = ctx
  const dwellS = typicalDwell(landsideOf(config).importDwell)
  const vessels = new Map(config.vessels.map((v) => [v.id, v]))
  const cranes = (v: VesselConfig) => Math.max(1, Math.min(v.maxSts, config.sts.length))
  const discharged = new Map<string, number>()
  const readyAt: Record<'full' | 'empty', number[]> = { full: [], empty: [] }
  for (const c of Object.values(state.containers)) {
    if (c.props.outbound.kind === 'rail' || c.custody.kind === 'wagon') continue // #564: it leaves, or comes, by train
    const list = c.full ? readyAt.full : readyAt.empty
    if (c.custody.kind === 'yardSlot' && c.pickupReadyAt !== undefined) list.push(c.pickupReadyAt)
    if (c.custody.kind !== 'vesselSlot') continue
    const v = vessels.get(c.vesselId) as VesselConfig
    const nth = (discharged.get(v.id) ?? 0) + 1
    discharged.set(v.id, nth)
    if (c.onwardVesselId === undefined) list.push(v.arrivalS + config.quay.mooringS + (nth * HOUR_S) / (EXPECTED_MOVES_PER_STS_HOUR * cranes(v)) + dwellS)
  }
  const undelivered = new Map(config.vessels.map((v) => [v.id, undeliveredBookings(ctx, v.id).length]))
  return {
    importsReadyAt: readyAt.full,
    emptiesReadyAt: readyAt.empty,
    emptiesHeld: Object.values(state.vesselSlots).filter((s) => s.emptyReq).length,
    takesExport: (t, booked) => {
      if (exportsForLaterCalls(ctx)) return true
      const open = config.vessels.filter((v) => exportWindowOpen(ctx, v, t))
      if (trucksDeliverBookings(config)) return open.reduce((n, v) => n + (undelivered.get(v.id) as number), 0) > booked
      return open.some((v) => v.load > 0)
    },
  }
}

/**
 * Vessels a truck may deliver an export box for now, with the number of boxes to deliver (weights). Normally the
 * vessels inside their export window that load something; with an empty start, any vessel that still lacks booked
 * boxes and whose window is open (min to max before ETA), or that has arrived (its load waits for the trucks). With
 * `exportsForLaterCalls` the exports beyond those bookings go to no vessel of the run.
 */
export function exportVessels(ctx: EngineContext): { vesselId: string; weight: number }[] {
  const { state } = ctx
  const out: { vesselId: string; weight: number }[] = []
  if (trucksDeliverBookings(ctx.config)) {
    for (const v of ctx.config.vessels) {
      if (state.vessels[v.id].status === 'departed') continue
      const n = undeliveredBookings(ctx, v.id).length
      if (n > 0 && exportWindowOpen(ctx, v, state.now)) out.push({ vesselId: v.id, weight: n })
    }
    return out
  }
  if (exportsForLaterCalls(ctx)) return out
  for (const v of ctx.config.vessels) {
    if (state.vessels[v.id].status !== 'scheduled') continue
    if (v.load > 0 && exportWindowOpen(ctx, v, state.now) && extraLoadCellOf(ctx, v.id, '40'))
      out.push({ vesselId: v.id, weight: v.load })
  }
  return out
}

/**
 * The next free cell of a vessel's bay plan for a delivered export box (legacy or pre-filled start), or null when full.
 * Booked by the scenario's one load-booking function (`scenario/loadBooking.ts#bookLoadCell`, #429), with the box's stored properties.
 */
function extraLoadCellOf(ctx: EngineContext, vesselId: string, size: ContainerSize, props?: ContainerState['props'], full = true) {
  const { state } = ctx
  const rule = loadStowageOf(ctx.config)
  const profileOf = (id: string | null | undefined) => {
    const c = id ? state.containers[id] : undefined
    return c ? profileOfContainer(c) : undefined
  }
  const slots = Object.values(state.vesselSlots)
    .filter((s) => s.vesselId === vesselId)
    .map((s) => (byProfileStowage(rule) && (s.loadPurpose || s.purpose !== 'discharge') ? { ...s, profile: profileOf(s.plannedContainerId ?? s.containerId) } : s))
  const profile = byProfileStowage(rule) && props ? profileKey({ pod: props.pod, laden: full, size }) : undefined
  const vessel = state.vessels[vesselId]
  // #446: a late export starts above the vessel's layered ROB, as the planned bookings do
  const floors = robStackFloors(vesselClass(vessel.sizeClass), vessel.robBoxes ?? [])
  return extraLoadCell(vessel.sizeClass, slots, size, vessel.robBays, { rule, profile, props, floors })
}

/**
 * V11-14: book a box a truck delivers (legacy or pre-filled start) against the vessel's bay plan: a new load slot
 * above the vessel's other load boxes, so the load flow fetches it like a booked one. Returns the slot id.
 */
function bookExtraExport(ctx: EngineContext, box: ContainerState, vesselId: string): string {
  const { state } = ctx
  const cell = extraLoadCellOf(ctx, vesselId, box.size, box.props, box.full) as NonNullable<ReturnType<typeof extraLoadCellOf>>
  const id = vesselSlotId(vesselId, cell.bay, cell.row, cell.tier, cell.half)
  const shared = state.vesselSlots[id]
  if (shared && shared.purpose === 'discharge') {
    // the cell's discharge slot has the same shape: it takes the booking (#203)
    shared.loadPurpose = 'load'
    shared.plannedContainerId = box.id
  } else {
    const replaced = shared
    const slot: VesselSlotState = { id, vesselId, ...cell, purpose: 'load', containerId: null, plannedContainerId: box.id }
    state.vesselSlots[id] = slot
    indexVesselSlotAdded(state, slot, replaced)
    if (replaced) occupancySlotCleared(state, replaced)
  }
  notePlanChanged(state)
  if (state.subsystems.shc !== 'off' && state.subsystems.asc !== 'off') state.vessels[vesselId].remainingLoad++
  return id
}

function newBox(ctx: EngineContext, owner: string, full: boolean, vesselId: string): ContainerState {
  const { state, config } = ctx
  const rng = () => landsideRandom(state)
  const size = pickWeighted<ContainerSize>(config.cargo.sizeMix, rng)
  const line = pickWeighted<string>(config.cargo.lines, rng)
  const ls = landside(state)
  let id = makeIso6346Id(LINE_OWNER_PREFIX[line], 500000 + ls.nextBox++)
  while (state.containers[id]) id = makeIso6346Id(LINE_OWNER_PREFIX[line], 500000 + ls.nextBox++)
  const custody = { kind: 'truck' as const, id: owner }
  const reefer = isReefer(config.cargo, id, full)
  const box = makeContainerState({
    id,
    size,
    full,
    line,
    vesselId,
    owner: custody,
    t: state.now,
    eventId: ctx.current.id,
    truckClaim: owner,
    reefer,
    props: drawContainerProps(config, state.propsSeed, {
      id,
      size,
      full,
      line,
      reefer,
      direction: full ? 'EXPORT' : 'STORAGE', // a truck brings either an export (booked to `vesselId`) or an empty for storage
      inbound: { kind: 'truck', id: owner },
      outboundVesselId: full && vesselId !== POOL_VESSEL_ID ? vesselId : undefined, // an export for a later call has no vessel in the run
      arrivalS: state.now,
    }),
  })
  state.containers[id] = box
  return box
}

interface Plan {
  transaction: TruckTransactionKind
  fallback: boolean
}

/** Which transactions the terminal can serve now. */
function feasibleKinds(ctx: EngineContext): Record<TruckTransactionKind, boolean> {
  const { state } = ctx
  const exports = exportsForLaterCalls(ctx) || exportVessels(ctx).length > 0
  const { imports, empties } = hasEligiblePickups(state)
  return { dropExport: exports, pickImport: imports, dropEmpty: true, pickEmpty: empties, dual: exports && imports }
}

/** Draw the transaction: the mix restricted to what is feasible; an infeasible scripted request or an empty mix falls back to dropEmpty. */
function drawTransaction(ctx: EngineContext, forced: TruckTransactionKind | undefined): Plan {
  const feasible = feasibleKinds(ctx)
  const rng = () => landsideRandom(ctx.state)
  if (forced) return feasible[forced] ? { transaction: forced, fallback: false } : { transaction: 'dropEmpty', fallback: true }
  const weights: Partial<Record<TruckTransactionKind, number>> = {}
  let total = 0
  for (const [kind, w] of Object.entries(landsideOf(ctx.config).mix) as [TruckTransactionKind, number][])
    if (w > 0 && feasible[kind]) {
      weights[kind] = w
      total += w
    }
  const drawn = total > 0 ? pickWeighted(weights, rng) : 'dropEmpty'
  // the draw above is always taken, so a mix with no feasible kind does not change the stream
  return { transaction: drawn, fallback: total === 0 && Object.values(landsideOf(ctx.config).mix).some((w) => (w ?? 0) > 0) }
}

/** What-if studies (#663): the box this truck came for in the other run. When it is not there, one that no later truck of that run comes for. */
function followedBox(script: TruckScript, candidates: ContainerState[], draw: (list: ContainerState[]) => ContainerState): ContainerState | undefined {
  const own = script.draws[script.at].picks
  const same = candidates.find((c) => own.includes(c.id))
  if (same) return same
  const later = new Set(script.draws.slice(script.at + 1).flatMap((d) => d.picks))
  const free = candidates.filter((c) => !later.has(c.id))
  return free.length > 0 ? draw(free) : undefined
}

/** Build the legs of a transaction at `ctx.state.now`, creating the boxes that ride in and claiming the ones that leave (`followed`: as the truck of another run did, if it can be had). */
function makeLegs(ctx: EngineContext, truck: string, transaction: TruckTransactionKind, followed?: TruckScript): TruckLeg[] {
  const { state } = ctx
  const rng = () => landsideRandom(state)
  const legs: TruckLeg[] = []
  const drop = (purpose: 'export' | 'empty') => {
    if (purpose === 'export') {
      const vessels = exportVessels(ctx)
      if (vessels.length === 0) {
        // #525: an export for a ship that calls after the simulated day: stored in the yard, booked to no vessel of the run
        legs.push({ kind: 'drop', purpose, containerId: newBox(ctx, truck, true, POOL_VESSEL_ID).id, done: false })
        return
      }
      const total = vessels.reduce((s, v) => s + v.weight, 0)
      let r = rng() * total
      let chosen = vessels[vessels.length - 1]
      for (const v of vessels) {
        r -= v.weight
        if (r < 0) {
          chosen = v
          break
        }
      }
      const open = undeliveredBookings(ctx, chosen.vesselId)
      const booked: ContainerState | undefined = open[open.length - 1]
      if (booked) {
        // an empty start: the truck brings the box booked to the vessel (the last in load sequence first, so the box loaded first ends up on top)
        booked.truckClaim = truck
        ctx.transferCustody(booked.id, { kind: 'truck', id: truck })
      }
      const box = booked ?? newBox(ctx, truck, true, chosen.vesselId)
      const slotId = booked ? undefined : bookExtraExport(ctx, box, chosen.vesselId)
      legs.push({ kind: 'drop', purpose, containerId: box.id, vesselId: chosen.vesselId, ...(slotId ? { slotId } : {}), done: false })
    } else {
      const box = newBox(ctx, truck, false, POOL_VESSEL_ID)
      legs.push({ kind: 'drop', purpose, containerId: box.id, done: false })
    }
  }
  const pick = (purpose: 'import' | 'empty') => {
    const candidates = eligiblePickups(state, purpose === 'import')
    const draw = (list: ContainerState[], r: number): ContainerState => list[Math.min(list.length - 1, Math.floor(r * list.length))]
    const r = rng()
    const box = (followed && followedBox(followed, candidates, (list) => draw(list, r))) ?? draw(candidates, r)
    box.truckClaim = truck
    legs.push({ kind: 'pick', purpose, containerId: box.id, done: false })
  }
  switch (transaction) {
    case 'dropExport':
      drop('export')
      break
    case 'pickImport':
      pick('import')
      break
    case 'dropEmpty':
      drop('empty')
      break
    case 'pickEmpty':
      pick('empty')
      break
    case 'dual':
      drop('export')
      pick('import')
      break
  }
  return legs
}

// ── truck motion helpers ────────────────────────────────────────────────────

/** Time and position at which the truck's planned motion on `axis` ends (null if it has none). */
function restOf(truck: TruckState, axis: 'x' | 'z'): { at: number; pos: number } | null {
  let last: MotionSegment | null = null
  for (const s of truck.motion) if (s.axis === axis && (last === null || s.t1 >= last.t1)) last = s
  return last ? { at: last.t1, pos: last.to } : null
}

/** Truck position (plan view) at `t` from its current plan; at rest it is at its node. */
export function truckPositionAt(graph: LandsideGraph, truck: Pick<TruckState, 'nodeId' | 'motion'>, t: number): { x: number; z: number } {
  const node = graph.nodes[truck.nodeId]
  const axis = (a: 'x' | 'z', rest: number): number => {
    let last: MotionSegment | null = null
    let first: MotionSegment | null = null
    for (const s of truck.motion) {
      if (s.axis !== a) continue
      first ??= s
      if (s.t0 <= t) last = s
    }
    if (last) return positionAt(last, t)
    return first ? first.from : rest
  }
  return { x: axis('x', node.x), z: axis('z', node.z) }
}

/** Shift a relative trip to start at `start` and install it as the truck's plan. */
function install(truck: TruckState, trip: TripBuilder<PlannedType>, start: number): void {
  const segments = trip.segments.map((s) => ({ ...s, t0: s.t0 + start, t1: s.t1 + start }))
  truck.motion = segments
  let prevAt = -Infinity
  truck.plan = trip.marks.map((m) => {
    const at = m.at + start
    const mine = segments.filter((s) => s.t1 <= at + 1e-9 && s.t1 > prevAt + 1e-9)
    prevAt = at
    return { type: m.type, at, segments: mine }
  })
}

function scheduleNext(ctx: EngineContext, truck: TruckState): void {
  const next = truck.plan[0]
  if (!next) return
  const subjects = { equipment: [truck.id], containers: truck.carrying ? [truck.carrying] : undefined }
  const base = { truckId: truck.id, segments: next.segments }
  switch (next.type) {
    case 'TruckGateIn':
      ctx.schedule(next.type, next.at, subjects, { ...base, laneId: truck.laneId as string, processingS: next.processingS ?? 0 })
      break
    case 'TruckRoutingToHolding':
      ctx.schedule(next.type, next.at, subjects, { ...base, holdingId: truck.holdingId as string, laneId: truck.laneId as string })
      break
    case 'TruckAtHolding':
      ctx.schedule(next.type, next.at, subjects, { ...base, holdingId: truck.holdingId as string })
      break
    case 'TruckRoutingToStall':
      ctx.schedule(next.type, next.at, subjects, { ...base, stallId: truck.stallId as string, laneId: truck.laneId })
      break
    case 'TruckReversingIntoStall':
    case 'TruckAtStall':
      ctx.schedule(next.type, next.at, subjects, { ...base, stallId: truck.stallId as string })
      break
    case 'TruckRoutingToExit':
    case 'TruckRoutingToTrack':
      break // scheduled by planExit and planTrackTrip with their reservations
    case 'TruckAtTrack':
      ctx.schedule(next.type, next.at, subjects, { ...base, bayId: (truck.tractor as RailTractorState).bayId })
      break
    case 'TruckGateOut':
      ctx.schedule(next.type, next.at, subjects, { ...base, laneId: truck.outLaneId as string, turnS: r3(next.at - (truck.gateInAt ?? next.at)) })
      break
    case 'TruckDeparted':
      ctx.schedule(next.type, next.at, { equipment: [truck.id] }, base)
      break
  }
}

/** Common phase handling: pop the plan, set the status, schedule the next phase. */
export function advance(ctx: EngineContext, e: EventOf<PlannedType>): TruckState {
  const truck = ctx.state.trucks[e.payload.truckId]
  const head = truck.plan.shift()
  if (head?.type !== e.type) throw new Error(`${truck.id}: unexpected ${e.type} (planned ${head?.type ?? 'nothing'})`)
  const status = STATUS_AFTER[e.type]
  if (status) truck.status = status
  scheduleNext(ctx, truck)
  return truck
}

const graphOf = (ctx: EngineContext): LandsideGraph => landsideGraphOf(ctx.config)

function processingTime(ctx: EngineContext, meanS: number): number {
  if (isInstant(ctx.state)) return 0
  const pct = landsideOf(ctx.config).gate.processingVariationPct ?? 0
  return pct === 0 ? meanS : Math.max(0, meanS * (1 + ((landsideRandom(ctx.state) * 2 - 1) * pct) / 100))
}

// ── gate queue ──────────────────────────────────────────────────────────────

/** What `gateQueue.ts` needs to plan a drive of `truck`, behind the drives of the trucks `ahead`. */
const queueDrive = (ctx: EngineContext, id: string, ahead: readonly TruckState[]): QueueDrive => ({
  id,
  now: ctx.state.now,
  drive: driveOf(ctx),
  corner: TRUCK_CORNER,
  instant: isInstant(ctx.state),
  ahead: ahead.map((t) => t.motion),
})

/** The trucks that have a gate lane and are not through yet: the last of them may still be driving up to the head of the queue. */
const trucksInLane = (state: SimState): TruckState[] => Object.values(state.trucks).filter((t) => t.status === 'in-lane')

/**
 * The queued trucks' motion: each moves up to its slot once its last move is over, keeping its distance to the truck in front (#614).
 * A promoted truck (TT-184) drives past the others to the head and takes no slot.
 */
function planQueueMoves(ctx: EngineContext): void {
  const { state } = ctx
  const graph = graphOf(ctx)
  const inLane = trucksInLane(state)
  const queue = landside(state).queue.map((id) => state.trucks[id])
  const passing = queue.filter((t) => t.promoted)
  let front: TruckState | null = null
  let slot = 0
  queue.forEach((truck, index) => {
    truck.queueIndex = index
    const ahead = [...inLane, ...(front ? [front] : []), ...(truck.promoted ? [] : passing.filter((p) => isAhead(graph, p.motion, truck.motion, state.now)))]
    const added = moveUpDrive(graph, truck.motion, slot, truck.promoted === true, queueDrive(ctx, truck.id, ahead))
    if (added.length > 0) truck.motion = [...currentMotion(truck.motion, state.now), ...added]
    if (truck.promoted) return
    front = truck
    slot++
  })
}

/**
 * TT-184: the head of the queue must not stop the trucks behind it when it cannot move and they can. The head has no free
 * stall it may use (a drop where every block with a free stall is without room for its box, a pick whose block has every
 * stall taken or no room for its rehandles) and either it is a drop-only truck (it would only wait in a holding position
 * for room that the picks behind it make) or no holding position is free (it cannot even wait) or no stall of any
 * occupancy could take it. The first queued truck (however far back) with a pick leg that has a free stall it may use then moves to the head
 * (the peak day at 0.1: six holding positions full of picks for one block with all stalls taken, picks for a nearly empty
 * block 3,000 s behind them). Otherwise the queue stays first come, first served.
 */
function bypassBlockedHead(ctx: EngineContext): void {
  const { state } = ctx
  const ls = landside(state)
  if (ls.queue.length < 2) return
  const head = state.trucks[ls.queue[0]]
  // #614: one truck at a time drives past the queue
  if (head.promoted || head.stallId !== null || head.holdingId !== null) return
  const room = roomReader(ctx)
  const stalls = graphOf(ctx).stalls
  const freeBlocks = new Set(stalls.filter((s) => ls.stalls[s.id].truckId === null).map((s) => s.blockId))
  // a truck with a pick is bound to its box's block: only that block's stalls need checking
  const canGo = (truck: TruckState): boolean => {
    const bound = truck.legs.some((l) => l.kind === 'pick') ? legalBlocks(ctx, truck) : null
    for (const b of bound ?? freeBlocks) if (freeBlocks.has(b) && stallLegal(ctx, truck, b, room)) return true
    return false
  }
  if (canGo(head)) return
  const picks = head.legs.some((l) => l.kind === 'pick')
  const holdingFree = Object.values(ls.holding).some((h) => h.truckId === null)
  const legalForHead = legalBlockReader(ctx, head, room)
  if (picks && holdingFree && stalls.some((s) => legalForHead(s.blockId))) return // it can wait in a holding position
  // TT-208: queued trucks with a pick and a free stall pass the head, at most one per free stall of their block (and per
  // free lane); each keeps its queue order among the promoted and takes a lane only once it is physically at the head
  // (`pumpGate`)
  const stallsLeft = new Map<string, number>()
  for (const s of stalls) if (ls.stalls[s.id].truckId === null) stallsLeft.set(s.blockId, (stallsLeft.get(s.blockId) ?? 0) + 1)
  let lanesLeft = 1
  const promoted: string[] = []
  for (let i = 1; i < ls.queue.length && lanesLeft > 0; i++) {
    const t = state.trucks[ls.queue[i]]
    if (!t.legs.some((l) => l.kind === 'pick') || !canGo(t)) continue
    const block = [...(legalBlocks(ctx, t) ?? [])].find((b) => (stallsLeft.get(b) ?? 0) > 0 && stallLegal(ctx, t, b, room))
    if (block === undefined) continue
    stallsLeft.set(block, (stallsLeft.get(block) ?? 0) - 1)
    lanesLeft--
    promoted.push(t.id)
  }
  if (promoted.length === 0) return
  ls.queue = [...promoted, ...ls.queue.filter((id) => !promoted.includes(id))]
  for (const id of promoted) state.trucks[id].promoted = true
  planQueueMoves(ctx)
}

/** Ask gateLaneAssignment for the head of the queue when a lane is free (one request at a time). */
function pumpGate(ctx: EngineContext): void {
  const { state } = ctx
  const ls = landside(state)
  if (ls.laneAsking !== null || ls.queue.length === 0) return
  const graph = graphOf(ctx)
  if (!graph.inLanes.some((l) => ls.inLanes[l.id].truckId === null)) return
  if (holdingOn(ctx)) bypassBlockedHead(ctx)
  const truck = state.trucks[ls.queue[0]]
  if (holdingOn(ctx)) {
    // TT-R16: a truck passes the gate only with a stall or a holding position reserved; one decision at a time
    if (ls.stallAsking !== null) return
    if (truck.stallId === null && truck.holdingId === null && !admit(ctx, truck)) return
  }
  if (truck.promoted) {
    // TT-208: a truck that passed a blocked head is admitted (stall or holding position) at once but takes a lane only when it stands at the head of the queue
    const at = restAt(truck.motion)
    if (at > state.now + 1e-9) {
      if (truck.headWakeAt !== at) {
        truck.headWakeAt = at
        ctx.schedule('TruckReachedGateHead', at, { equipment: [truck.id] }, { truckId: truck.id })
      }
      return
    }
  }
  ls.laneAsking = truck.id
  ctx.requestDecision(
    'gateLaneAssignment',
    {
      truckId: truck.id,
      transaction: truck.transaction,
      queueLength: ls.queue.length,
      waitedS: r3(state.now - truck.arrivedAt),
      lanes: graph.inLanes.map((l) => ({
        laneId: l.id,
        index: l.index,
        free: ls.inLanes[l.id].truckId === null,
        processed: ls.inLanes[l.id].processed,
      })),
    },
    { equipment: [truck.id] },
  )
}

function gateTrip(ctx: EngineContext, truck: TruckState, lane: GateLaneLayout): { trip: TripBuilder<PlannedType>; processingS: number } {
  const graph = graphOf(ctx)
  // a truck that drove past the queue stands beside its head
  const head = { ...waypoints(graph, [graph.gate.queueHeadNode])[0], x: restOf(truck, 'x')?.pos ?? graph.gate.queueX }
  const trip = new TripBuilder<PlannedType>(graph, truck.id, head, isInstant(ctx.state), TRUCK_CORNER)
  const path = landsideRoute(graph, graph.gate.queueHeadNode, lane.kioskNode)
  trip.driveThrough(waypoints(graph, path).slice(1), driveOf(ctx))
  const processingS = processingTime(ctx, landsideOf(ctx.config).gate.inProcessingS)
  trip.dwell(processingS)
  trip.mark('TruckGateIn')
  return { trip, processingS }
}

/** [A] How long a truck that drove up with others behind it stands at the head of the queue before it goes on to its lane (s). */
const HEAD_PAUSE_S = 0.5

function resolveLane(ctx: EngineContext, truckId: string, laneId: string | null): void {
  const { state } = ctx
  const ls = landside(state)
  ls.laneAsking = null
  if (laneId === null) return
  const graph = graphOf(ctx)
  const lane = graph.inLanes.find((l) => l.id === laneId)
  if (!lane) throw new Error(`gateLaneAssignment handler returned ${laneId}, which is not an inbound lane (${graph.inLanes.map((l) => l.id).join(', ')})`)
  if (ls.inLanes[laneId].truckId !== null)
    throw new Error(`gateLaneAssignment handler returned ${laneId} for ${truckId}, but that lane is busy with ${ls.inLanes[laneId].truckId}`)
  if (ls.queue[0] !== truckId) {
    pumpGate(ctx) // the queue changed while the reply was on its way
    return
  }
  const truck = state.trucks[truckId]
  ls.queue.shift()
  ls.inLanes[laneId].truckId = truckId
  truck.status = 'in-lane'
  truck.laneId = laneId
  truck.gateStartedAt = state.now
  truck.queueIndex = -1
  delete truck.promoted
  delete truck.headWakeAt
  const k = counters(state)
  const waited = state.now - truck.arrivedAt
  k.gateWaitSumS += waited
  k.gateWaitMaxS = Math.max(k.gateWaitMaxS, waited)
  // it may have the lane while it is still driving up: the way through the gate follows that drive
  const drivingUp = currentMotion(truck.motion, state.now)
  const { trip, processingS } = gateTrip(ctx, truck, lane)
  // with a truck close behind it comes to a stand at the head first: swinging over on the move it would drop back towards that truck (#614)
  const pauseS = drivingUp.some((s) => s.t1 > state.now) && ls.queue.length > 0 && !isInstant(state) ? HEAD_PAUSE_S : 0
  install(truck, trip, Math.max(state.now, restAt(drivingUp)) + pauseS)
  truck.motion = [...drivingUp, ...truck.motion]
  truck.plan[0].processingS = r3(processingS)
  truck.nodeId = lane.kioskNode
  ctx.schedule('TruckGateStarted', state.now, { equipment: [truck.id] }, {
    truckId,
    laneId,
    queueWaitS: r3(waited),
    queueLength: ls.queue.length,
  })
  planQueueMoves(ctx)
}

// ── transfer stalls ─────────────────────────────────────────────────────────

const stallOptions = (ctx: EngineContext, from: string, only: (s: LandsideGraph['stalls'][number]) => boolean = () => true) => {
  const { state } = ctx
  const graph = graphOf(ctx)
  const ls = landside(state)
  return graph.stalls.filter(only).map((s) => ({
    stallId: s.id,
    blockId: s.blockId,
    x: s.x,
    z: s.z,
    occupiedBy: ls.stalls[s.id].truckId,
    distanceM: roadDistance(graph, from, graph.stallNode[s.id]),
  }))
}

const distCache = new WeakMap<LandsideGraph, Map<string, number>>()
export function roadDistance(graph: LandsideGraph, from: string, to: string): number {
  let cache = distCache.get(graph)
  if (!cache) distCache.set(graph, (cache = new Map()))
  const key = `${from}>${to}`
  let d = cache.get(key)
  if (d === undefined) {
    const path = landsideRoute(graph, from, to)
    d = 0
    for (let i = 1; i < path.length; i++) d += Math.abs(graph.nodes[path[i]].x - graph.nodes[path[i - 1]].x) + Math.abs(graph.nodes[path[i]].z - graph.nodes[path[i - 1]].z)
    cache.set(key, d)
  }
  return d
}

/** #577: trucks are served in the handover area beside the gate, not at the blocks. */
const gateAreaOn = (state: SimState): boolean => state.landside?.gateArea !== undefined

/** Block of a yard-slot id. */
const blockOfSlot = (slotId: string): string => parseYardSlotId(slotId).blockId

/** The blocks whose stalls a truck may use: the block holding the box it picks (an ASC only reaches the stalls of its own block); every block for a drop. */
function legalBlocks(ctx: EngineContext, truck: TruckState): Set<string> | null {
  if (gateAreaOn(ctx.state)) return null // #577: a place beside the gate serves every block
  const blocks = new Set<string>()
  for (const leg of truck.legs) {
    if (leg.kind !== 'pick') continue
    // TT-183: the block the pick's retrieval job was made for (the box's block when the truck arrived). A box that is not in
    // a slot at this moment (in an ASC's hands) used to leave every stall legal, and a stall in another block is never served
    const job = Object.values(ctx.state.ascJobs).find((j) => j.truckId === truck.id && j.containerId === leg.containerId)
    if (job) {
      blocks.add(job.blockId)
      continue
    }
    const box = ctx.state.containers[leg.containerId]
    if (box.custody.kind === 'yardSlot') blocks.add(blockOfSlot(box.custody.id))
  }
  return blocks.size > 0 ? blocks : null
}

/**
 * TT-175: the cells of `blockId` that boxes like `box` may fill now, 0 = it takes none. The block-room filter the SHC pads
 * use (#165), and the legal slots for the box on the stacks the TOS would see (`candidateSlots`): a 40 ft box needs two
 * bays free in one row, which a block of loose cells may not have. The stacks view is the one `yardAllocation` gets.
 */
function legalCells(ctx: EngineContext, blockId: string, box: ContainerState): number {
  const { state } = ctx
  const spec = blockSpecsById(ctx.config).get(blockId)
  const yard = state.yardBlocks[blockId]
  if (!spec || !yard || blockRoom(ctx, blockId, box) <= 0) return 0
  const slots = candidateSlots({
    blockId,
    bays: spec.bays,
    rows: spec.rows,
    tiers: spec.tiers,
    size: box.size,
    blockX: spec.x,
    firstBayZ: spec.firstBayZ,
    wtpX: spec.x,
    wtpZ: spec.wtpZ,
    heights: withoutPendingPickups(state, blockId, yard),
    topVessels: yard.topVessels.slice(),
    stackSpans: stackSpansOf(state, blockId),
    ...reeferFields(spec, box.reefer),
    ...reserveFields(spec),
  })
  return slots.reduce((n, c) => n + (spec.tiers - c.tier + 1) * c.span, 0)
}

/** `legalCells` for one decision: each block and box kind is worked out once, however many stalls and trucks ask. */
function roomReader(ctx: EngineContext): (blockId: string, box: ContainerState) => number {
  const memo = new Map<string, number>()
  return (blockId, box) => {
    const key = `${blockId}|${box.size}|${box.reefer === true}`
    let cells = memo.get(key)
    if (cells === undefined) memo.set(key, (cells = legalCells(ctx, blockId, box)))
    return cells
  }
}

/**
 * TT-175: may `truck` take a stall of `blockId`? A truck that picks is bound to the block of its box (an ASC only reaches
 * its own block's stalls). A drop-only truck needs the block to take every box it drops: a stall is not offered where the
 * box would meet "full" with the truck standing at the stall.
 */
function stallLegal(ctx: EngineContext, truck: TruckState, blockId: string, room: (blockId: string, box: ContainerState) => number): boolean {
  if (gateAreaOn(ctx.state)) return placeLegal(ctx, truck, room)
  if (truck.legs.some((l) => l.kind === 'pick')) {
    const blocks = legalBlocks(ctx, truck)
    if (blocks !== null && !blocks.has(blockId)) return false
    // TT-185: a pick-only truck goes to its block only when the rehandles its boxes need have target room there (a dual
    // transaction's own drop is another matter: its pick frees room)
    if (truck.legs.every((l) => l.kind === 'pick' && !l.done)) {
      const spec = blockSpecsById(ctx.config).get(blockId)
      if (spec) {
        for (const job of Object.values(ctx.state.ascJobs)) if (job.truckId === truck.id && job.blockId === blockId && !rehandleRoomFor(ctx.state, spec, job)) return false
        // TT-215: and the picks already admitted to the block keep their room with this truck among them
        if (!admittedPicksKeepRoom(ctx.state, spec, truck.id)) return false
      }
    }
    return true
  }
  if (!truck.legs.every((l) => l.kind !== 'drop' || room(blockId, ctx.state.containers[l.containerId]) > 0)) return false
  // #455: the picks already admitted to the block keep the room their rehandles need with this truck's drops among them
  const spec = blockSpecsById(ctx.config).get(blockId)
  if (spec && !admittedPicksKeepRoom(ctx.state, spec, truck.id)) return false
  // #184: the room a block shows counts only drops whose truck already stands at its stall (their jobs exist). Trucks still
  // driving to a stall of the block would each find the same last cells and several would meet "full" at the stall
  // (the peak day's stranded T0481 at B03-TS5, with the block at 90 %), so their drops come off the room first
  const committed = committedDropCells(ctx.state, blockId, truck.id)
  if (committed === 0) return true
  // free cells no drop may use (reserved stacks, stacks a truck is coming for) are no room for the drops ahead either
  const legal = Math.min(
    ...truck.legs
      .filter((l) => l.kind === 'drop')
      .map((l) => ctx.state.containers[l.containerId])
      .map((box) => Math.min(blockRoom(ctx, blockId, box), room(blockId, box))),
  )
  return legal - committed >= dropCells(ctx.state, truck)
}

/** `stallLegal` for one truck in one decision: each block is worked out once, however many stalls it has. */
function legalBlockReader(ctx: EngineContext, truck: TruckState, room: (blockId: string, box: ContainerState) => number): (blockId: string) => boolean {
  const memo = new Map<string, boolean>()
  return (blockId) => {
    let legal = memo.get(blockId)
    if (legal === undefined) memo.set(blockId, (legal = stallLegal(ctx, truck, blockId, room)))
    return legal
  }
}

/**
 * #577: may `truck` take a place beside the gate? A pick-only truck when its block has room to dig its box out, a drop-only
 * truck when the yard has room for its box after the drops of the trucks already at a place or driving to one (which block
 * takes it is decided when a carrier takes the box). The rules are those of `stallLegal`, over all blocks for a drop.
 */
function placeLegal(ctx: EngineContext, truck: TruckState, room: (blockId: string, box: ContainerState) => number): boolean {
  const { state } = ctx
  const specs = blockSpecsById(ctx.config)
  if (truck.legs.every((l) => l.kind === 'pick'))
    return Object.values(state.ascJobs).every((job) => {
      if (job.truckId !== truck.id) return true
      const spec = specs.get(job.blockId)
      return !spec || (rehandleRoomFor(state, spec, job) && admittedPicksKeepRoom(state, spec, truck.id))
    })
  if (truck.legs.some((l) => l.kind === 'pick')) return true
  let committed = 0
  for (const other of Object.values(state.trucks)) if (other.id !== truck.id && other.stallId !== null) committed += dropCells(state, other)
  let free = 0
  for (const id of specs.keys()) free += Math.max(0, landRoom(ctx, id, state.containers[truck.legs[0].containerId], room))
  return free - committed >= dropCells(state, truck)
}

/** #577: cells of the block a box like `box` may still take, less the boxes carriers are bringing. */
function landRoom(ctx: EngineContext, blockId: string, box: ContainerState, room: (blockId: string, box: ContainerState) => number): number {
  const { state } = ctx
  const racks = state.yardBlocks[blockId]?.reeferRacks !== undefined
  const coming = incomingLandBoxes(state, blockId)
    .map((id) => state.containers[id])
    .reduce((n, c) => n + (racks && c.reefer !== box.reefer ? 0 : cellsOfSize(c.size)), 0)
  return Math.min(blockRoom(ctx, blockId, box), room(blockId, box) - coming)
}

/** #577: may a carrier bring `box` to a landside pad of the block? The digs the block has promised keep their room. */
export function landsideRoomFor(ctx: EngineContext, blockId: string, box: ContainerState): boolean {
  const spec = blockSpecsById(ctx.config).get(blockId)
  return spec !== undefined && landRoom(ctx, blockId, box, (id, c) => legalCells(ctx, id, c)) >= cellsOfSize(box.size) && admittedPicksKeepRoom(ctx.state, spec, box.truckClaim ?? '')
}

const cellsOfSize = (size: ContainerState['size']): number => (size === '20' ? 1 : 2)

/** Stack cells the drop legs of `truck` still need. */
function dropCells(state: SimState, truck: TruckState): number {
  let n = 0
  for (const l of truck.legs) if (l.kind === 'drop' && !l.done) n += cellsOfSize(state.containers[l.containerId].size)
  return n
}

/** Cells that the drops of other trucks with a stall of `blockId`, not yet standing in it, will need (no job exists for them yet). */
function committedDropCells(state: SimState, blockId: string, exceptTruckId: string): number {
  let n = 0
  for (const st of Object.values(landside(state).stalls)) {
    if (st.blockId !== blockId || st.truckId === null || st.truckId === exceptTruckId) continue
    const other = state.trucks[st.truckId]
    if (other.atStallAt === null) n += dropCells(state, other)
  }
  return n
}

/** Ask transferStallSelection for `truck` (one request at a time): the stalls it may use, from where it stands now. */
function askStall(ctx: EngineContext, truck: TruckState): void {
  const { state } = ctx
  const ls = landside(state)
  const room = roomReader(ctx)
  const blockLoad: Record<string, number> = Object.fromEntries([...blockSpecsById(ctx.config).keys()].map((id) => [id, 0]))
  if (gateAreaOn(state)) blockLoad[HANDOVER_ID] = 0
  for (const st of Object.values(ls.stalls)) if (st.truckId !== null) blockLoad[st.blockId]++
  for (const other of ls.stallWaiting.includes(truck.id) ? ls.stallWaiting : [...ls.stallWaiting, truck.id]) {
    const b = legalBlocks(ctx, state.trucks[other])
    if (b !== null) for (const x of b) blockLoad[x]++
  }
  // TT-184: a truck whose drop met "full" is offered the stalls of the other blocks only
  const ahead = reachableStall(ctx, truck)
  const legal = legalBlockReader(ctx, truck, room)
  ls.stallAsking = truck.id
  ctx.requestDecision(
    'transferStallSelection',
    {
      truckId: truck.id,
      transaction: truck.transaction,
      legs: truck.legs.map((l) => {
        const box = state.containers[l.containerId]
        return {
          kind: l.kind,
          purpose: l.purpose,
          containerId: l.containerId,
          size: box.size,
          blockId: l.kind === 'pick' && box.custody.kind === 'yardSlot' ? blockOfSlot(box.custody.id) : null,
        }
      }),
      stalls: stallOptions(ctx, truck.nodeId, ahead).filter((o) => legal(o.blockId)),
      blockLoad,
      blockFill: Object.fromEntries(Object.values(state.yardBlocks).map((y) => [y.id, fillFor(y, truck.legs.some((l) => l.kind === 'drop' && state.containers[l.containerId].reefer === true))])),
    },
    { equipment: [truck.id] },
  )
}

/**
 * Ask transferStallSelection for the first waiting truck that has a free stall it may use (one request at a
 * time). A truck whose block has no free stall does not hold up the trucks behind it.
 */
function pumpStalls(ctx: EngineContext): void {
  const { state } = ctx
  const ls = landside(state)
  if (ls.stallAsking !== null || (ls.stallWaiting.length === 0 && !ls.fullDrops?.length)) return
  const graph = graphOf(ctx)
  const room = roomReader(ctx)
  for (const id of ls.stallWaiting) {
    const truck = state.trucks[id]
    const legal = legalBlockReader(ctx, truck, room)
    if (!graph.stalls.some((s) => ls.stalls[s.id].truckId === null && legal(s.blockId))) continue
    askStall(ctx, truck)
    return
  }
  // TT-184: a drop that met "full" at its stall goes to a free stall of another block that takes it
  const full = ls.fullDrops
  if (!full) return
  for (const id of full.slice()) {
    const truck = state.trucks[id]
    if (!truck || !rerouting(ctx, truck)) {
      full.splice(full.indexOf(id), 1)
      continue
    }
    const ahead = reachableStall(ctx, truck)
    const legal = legalBlockReader(ctx, truck, room)
    if (!graph.stalls.some((s) => ahead(s) && ls.stalls[s.id].truckId === null && legal(s.blockId))) continue
    askStall(ctx, truck)
    return
  }
}

/**
 * TT-184: a drop-only truck stands at its stall and every drop it has met "full" in the block (`allocation` full, no ASC
 * started): it may take another block's stall. Not for a truck that has a pick (its box is in this block) or has begun.
 */
function rerouting(ctx: EngineContext, truck: TruckState): boolean {
  if (truck.stallId === null || truck.atStallAt === null || truck.status !== 'at-stall') return false
  if (!truck.legs.every((l) => l.kind === 'drop' && !l.done)) return false
  const jobs = Object.values(ctx.state.ascJobs).filter((j) => j.truckId === truck.id)
  return jobs.length === truck.legs.length && jobs.every((j) => j.allocation === 'full' && j.ascId === null)
}

/**
 * TT-184: the stalls a truck may be sent to from where it stands. The inbound road runs one way (east), so a truck
 * standing at a stall (or a holding position) reaches only the stalls further east, and a truck whose drop met "full"
 * only those of another block. A truck that is not rerouting may use every stall (every one is reachable from the gate
 * and from the holding positions, which lie west of all stall spurs).
 */
function reachableStall(ctx: EngineContext, truck: TruckState): (s: LandsideGraph['stalls'][number]) => boolean {
  if (!rerouting(ctx, truck)) return () => true
  const here = landside(ctx.state).stalls[truck.stallId as string]
  const from = graphOf(ctx).stalls.find((s) => s.id === here.id) as LandsideGraph['stalls'][number]
  if (truck.tractor) return (s) => s.blockId !== here.blockId // its lane beside the track leads round to every block
  const { dir } = graphOf(ctx)
  return (s) => dir * (s.x - from.x) > 1e-9 && s.blockId !== here.blockId
}

/** TT-184: the yardAllocation reply for a truck's drop was "full": the truck is sent elsewhere when a stall of another block takes it. */
export function dropMetFull(ctx: EngineContext, job: AscJob): void {
  if (ctx.state.landside === null || job.truckId === undefined) return
  const truck = ctx.state.trucks[job.truckId]
  if (!truck || !rerouting(ctx, truck)) return
  const ls = landside(ctx.state)
  if (cassetteOf(truck)?.nextStallId) return
  const list = (ls.fullDrops ??= [])
  if (!list.includes(truck.id)) list.push(truck.id)
  pumpStalls(ctx)
}

/** The truck leaves the stall whose block is full for `stallId`, which is kept for it. */
function changeStall(ctx: EngineContext, truck: TruckState, stallId: string): void {
  const { state } = ctx
  const { stalls } = landside(state)
  for (const job of Object.values(state.ascJobs)) if (job.truckId === truck.id) delete state.ascJobs[job.id]
  stalls[truck.stallId as string].truckId = null
  truck.atStallAt = null
  truck.stallId = stallId
  planStallTrip(ctx, truck, stallId)
}

/** TT-175: a block has room again (an ASC took a box out of its stacks): the trucks waiting for a stall are asked again. */
export function stallRoomAppeared(ctx: EngineContext): void {
  if (ctx.state.landside === null) return
  pumpStalls(ctx)
  if (holdingOn(ctx)) pumpGate(ctx)
}

// ── stall admission and holding (TT-R16) ────────────────────────────────────

/** True when the scenario has holding positions: the gate then admits trucks against stall and holding capacity. */
const holdingOn = (ctx: EngineContext): boolean => Object.keys(landside(ctx.state).holding).length > 0

/** TT-R18: close the holding-use integral up to now; call before the occupied count changes. */
function touchHolding(state: SimState): void {
  const k = counters(state)
  k.holdBusyS += holdingInUse(state) * (state.now - k.holdLastT)
  k.holdLastT = state.now
}

/** TT-R18: a truck starts (`+1`) or ends (`-1`) a drive on the internal roads; `driveS` accumulates its inbound driving. */
function driveStep(state: SimState, truck: TruckState, delta: 1 | -1, inbound: boolean): void {
  if (truck.tractor) return
  const k = counters(state)
  k.roadBusyS += k.roadNow * (state.now - k.roadLastT)
  k.roadLastT = state.now
  k.roadNow += delta
  k.roadMax = Math.max(k.roadMax, k.roadNow)
  if (delta === 1) truck.driveSince = state.now
  else {
    if (inbound && truck.driveSince !== null) truck.driveS += state.now - truck.driveSince
    truck.driveSince = null
  }
}

const holdingInUse = (state: SimState): number => Object.values(landside(state).holding).filter((h) => h.truckId !== null).length

/**
 * Admission of the head of the gate queue (called with a free inbound lane). A stall that can take it is reserved first
 * (the transferStallSelection decision, answered later: returns false and the reply re-runs the gate); with none free a
 * free holding position is reserved (true: the truck may go through); with holding full the truck stays outside the gate.
 */
function admit(ctx: EngineContext, truck: TruckState): boolean {
  const { state } = ctx
  const ls = landside(state)
  const graph = graphOf(ctx)
  const legal = legalBlockReader(ctx, truck, roomReader(ctx))
  if (graph.stalls.some((s) => ls.stalls[s.id].truckId === null && legal(s.blockId))) {
    askStall(ctx, truck)
    return false
  }
  const free = Object.values(ls.holding).find((h) => h.truckId === null)
  if (free) {
    touchHolding(state)
    free.truckId = truck.id
    truck.holdingId = free.id
    const k = counters(state)
    k.admittedToHolding++
    k.holdingMax = Math.max(k.holdingMax, holdingInUse(state))
    ctx.schedule('TruckHoldingAssigned', state.now, { equipment: [truck.id] }, { truckId: truck.id, holdingId: free.id, holdingInUse: holdingInUse(state) })
    return true
  }
  if (!truck.heldOutside) {
    truck.heldOutside = true
    counters(state).heldOutside++
    ctx.schedule('TruckHeldOutside', state.now, { equipment: [truck.id] }, { truckId: truck.id, queueLength: ls.queue.length })
  }
  return false
}

function resolveStall(ctx: EngineContext, truckId: string, stallId: string | null): void {
  const { state } = ctx
  const ls = landside(state)
  ls.stallAsking = null
  if (stallId === null) return
  const stall = ls.stalls[stallId]
  if (!stall) throw new Error(`transferStallSelection handler returned ${stallId}, which is not a transfer stall`)
  if (stall.truckId !== null) throw new Error(`transferStallSelection handler returned ${stallId} for ${truckId}, but ${stall.truckId} holds it`)
  const truck = state.trucks[truckId]
  if (truck && ls.fullDrops?.includes(truckId)) {
    // TT-184: leave the stall whose block is full for one that takes the box
    if (!rerouting(ctx, truck) || !reachableStall(ctx, truck)(graphOf(ctx).stalls.find((s) => s.id === stallId) as LandsideGraph['stalls'][number])) {
      pumpStalls(ctx)
      return
    }
    ls.fullDrops.splice(ls.fullDrops.indexOf(truckId), 1)
    stall.truckId = truckId
    const cassette = cassetteOf(truck)
    if (cassette) {
      cassette.nextStallId = stallId
      requestTractor(ctx, truck, 'other-place')
    } else changeStall(ctx, truck, stallId)
    pumpStalls(ctx)
    if (holdingOn(ctx)) pumpGate(ctx)
    return
  }
  const admitting = holdingOn(ctx) && truck?.status === 'queued' && ls.queue[0] === truckId
  if (!admitting && !ls.stallWaiting.includes(truckId)) {
    pumpStalls(ctx)
    return
  }
  const allowed = legalBlocks(ctx, truck)
  if (allowed !== null && !allowed.has(stall.blockId))
    throw new Error(`transferStallSelection handler returned ${stallId} for ${truckId}, but its box is in ${[...allowed].join(', ')} (an ASC only serves the stalls of its own block)`)
  stall.truckId = truckId
  truck.stallId = stallId
  if (admitting) {
    // reserved before the truck is sent: the trip is planned when it is through the gate (TruckGateIn)
    counters(state).admittedToStall++
    ctx.schedule('TruckStallReserved', state.now, { equipment: [truck.id] }, { truckId, stallId, blockId: stall.blockId })
    pumpGate(ctx)
    return
  }
  ls.stallWaiting.splice(ls.stallWaiting.indexOf(truckId), 1)
  if (truck.holdingAt !== null) {
    const k = counters(state)
    const held = state.now - truck.holdingAt
    k.holdingWaitSumS += held
    k.holdingWaitMaxS = Math.max(k.holdingWaitMaxS, held)
    k.holdingWaitCount++
  }
  if (cassetteOf(truck)) {
    truck.status = 'waiting-for-tractor'
    requestTractor(ctx, truck, 'place')
  } else planStallTrip(ctx, truck, stallId)
  pumpStalls(ctx)
  if (holdingOn(ctx)) pumpGate(ctx)
}

/** The waypoints after the first of a path backed along: its edges are driven against their direction. */
function backwards(graph: LandsideGraph, path: string[]): Waypoint[] {
  return path.slice(1).map((id, i) => {
    const edge = graph.edges.find((e) => (e.from === path[i] && e.to === id) || (e.from === id && e.to === path[i]))
    return { nodeId: id, x: graph.nodes[id].x, z: graph.nodes[id].z, zone: graph.nodes[id].zone, edgeZone: edge?.zone ?? null }
  })
}

/**
 * #455: the way into a transfer stall, reversing in. From `from` (a gate kiosk or a holding position; out of a holding
 * spur the truck reverses first, tail to the west, #454) it drives east to its block, into the manoeuvring lane and past
 * the stall's junction to the set-up point, marks `TruckReversingIntoStall`, pauses `alignPauseS` to line up, then backs
 * in at `reverseSpeedMps`: west along the lane to the junction, then down the spur (both legs marked reverse). The road
 * beside the lane stays free. From reaching the junction it holds the junction and every section and intersection of the
 * lane out to the set-up point until its cab is off the lane, and its own stall zone until
 * it is in; never a neighbouring stall. Instant mode: the pause and the legs take no time, the events keep their order.
 */
export function reverseIntoStall(ctx: EngineContext, trip: TripBuilder<PlannedType>, from: string, stallId: string, marked = true): void {
  const graph = graphOf(ctx)
  const cfg = stallReverseOf(ctx.config)
  const rev = graph.stallReverse[stallId]
  const drive = driveOf(ctx)
  const backing: AxisProfile = { vMax: cfg.reverseSpeedMps, accel: drive.accel, decel: drive.decel }
  const holding = graph.holding.find((h) => h.nodeId === from)
  if (holding) trip.driveThrough(backwards(graph, holding.backOut), backing, undefined, { reverseRuns: Infinity })
  // through the junction: the next block's lane may start between the junction and the set-up point (#563)
  const toJunction = landsideRoute(graph, holding ? (holding.backOut[holding.backOut.length - 1]) : from, graph.stallJunction[stallId])
  const path = [...toJunction, ...rev.path.slice(0, -2).reverse()]
  trip.driveThrough(waypoints(graph, path).slice(1), drive)
  // the last run reaches the set-up point eastbound along the manoeuvring lane, through the junction
  const atJunction = trip.s - rev.edges[0].lengthM
  if (marked) trip.mark('TruckReversingIntoStall')
  trip.dwell(cfg.alignPauseS)
  const back = backwards(graph, rev.path)
  trip.driveThrough(back, backing, undefined, { reverseRuns: Infinity })
  const zones = new Set<string>()
  for (const id of rev.path) if (graph.nodes[id].zone) zones.add(graph.nodes[id].zone as string)
  for (const w of back) if (w.edgeZone) zones.add(w.edgeZone)
  // the lane is free again once the cab is back past its edge; the stall is held until the truck is in (`hold` adds the clearance)
  const cabOffLane = Math.min(trip.s, trip.s - rev.edges[1].lengthM + ROAD_HALF_WIDTH_M + TRUCK_FRONT_M)
  for (const zone of zones) trip.hold(zone, atJunction, zone === stallId ? trip.s : cabOffLane - TRUCK_ZONE_CLEARANCE_M)
}

/** A trip of a truck or tractor that stands at a node. */
export const startTrip = (ctx: EngineContext, id: string, nodeId: string): TripBuilder<PlannedType> =>
  new TripBuilder<PlannedType>(graphOf(ctx), id, waypoints(graphOf(ctx), [nodeId])[0], isInstant(ctx.state), TRUCK_CORNER)

export const driveSpeed = (ctx: EngineContext): number => driveOf(ctx).vMax

/** A truck's trip as it is drawn. */
const drawn = (state: SimState, truck: TruckState, motion: readonly MotionSegment[]): DrawnTrip | null =>
  drawnTrip(motion, truckLoadOffsetM(truck.id, state.containers[truck.legs[0]?.containerId]?.size))

/**
 * The first start at which a trip's zones are free and it keeps clear of every other trip, as trucks are drawn (#622): of a truck, or of a
 * tractor on its way to a cassette. `leaves`: it is gone where the trip ends, else it stands there.
 */
export function tripStart(ctx: EngineContext, who: TruckState | CassetteTractorState, trip: TripBuilder<PlannedType>, windows: WindowSpec[], { leaves = false } = {}): number {
  const { state } = ctx
  const next = startFinder(state.reservations, windows, state.now)
  if (isInstant(state)) return next(state.now)
  const underWay = (o: { id: string; motion: readonly MotionSegment[] }) => o.id !== who.id && o.motion.some((s) => s.t1 > state.now)
  // the queue and the gate lanes have a distance of their own (`gateQueue.ts`)
  const trucks = Object.values(state.trucks).filter((o) => o.status !== 'queued' && o.status !== 'in-lane' && underWay(o))
  const tractors = Object.values(state.rail?.tractors ?? {}).filter(underWay)
  const others = [...trucks.map((o) => drawn(state, o, o.motion)), ...tractors.map((o) => drawnTrip(o.motion, 0))].filter((o) => o !== null)
  const mine = 'legs' in who ? drawn(state, who, trip.segments) : drawnTrip(trip.segments, 0)
  return clearTruckStart(mine, others, state.now, next, !leaves)
}

/** Plan and reserve the truck's trip from where it stands to its stall (reserved already) and announce it. */
function planStallTrip(ctx: EngineContext, truck: TruckState, stallId: string): void {
  const { state } = ctx
  const graph = graphOf(ctx)
  const stall = landside(state).stalls[stallId]
  const truckId = truck.id
  truck.stallAssignedAt = state.now
  const trip = startTrip(ctx, truck.id, truck.nodeId)
  trip.mark('TruckRoutingToStall')
  reverseIntoStall(ctx, trip, truck.nodeId, stallId)
  if (cassetteOf(truck)) trip.dwell(LEAVE_CASSETTE_S)
  trip.mark('TruckAtStall')
  const windows = trip.windows()
  const start = tripStart(ctx, truck, trip, windows)
  const reservations = reserve(state, truck.id, windows, start)
  install(truck, trip, start)
  truck.nodeId = graph.stallNode[stallId]
  for (const job of Object.values(state.ascJobs)) if (job.truckId === truckId && job.kind === 'retrieve' && !job.landPad) job.stallId = stallId
  // a tractor waits from when its box was on its trailer, or when it was called for one (`sendTractor`)
  const waited = state.now - (truck.tractor ? truck.arrivedAt : (truck.gateInAt as number))
  if (!truck.tractor) {
    const k = counters(state)
    k.stallAllocWaitSumS += waited
    k.stallAllocWaitMaxS = Math.max(k.stallAllocWaitMaxS, waited)
  }
  ctx.schedule('TruckStallAssigned', state.now, { equipment: [truck.id] }, {
    truckId,
    stallId,
    blockId: stall.blockId,
    departAt: start,
    waitedS: r3(waited),
    reservations,
  })
  if (gateAreaOn(state)) dispatchPicks(ctx, truck) // #577: its box may come out onto a landside pad
  else if (preRetrievalOn(ctx.config)) maybeDispatchAsc(ctx, stall.blockId) // the box may be fetched before the truck arrives
}

/** Have the blocks of the truck's picks look at their work again. */
function dispatchPicks(ctx: EngineContext, truck: TruckState): void {
  for (const b of new Set(Object.values(ctx.state.ascJobs).filter((j) => j.truckId === truck.id).map((j) => j.blockId))) maybeDispatchAsc(ctx, b)
}

/** Plan and reserve the trip from the kiosk to the truck's holding position (reserved at admission). */
function planHoldingTrip(ctx: EngineContext, truck: TruckState): void {
  const { state } = ctx
  const graph = graphOf(ctx)
  const lane = graph.inLanes.find((l) => l.id === truck.laneId) as GateLaneLayout
  const holding = graph.holding.find((h) => h.id === truck.holdingId) as HoldingLayout
  const trip = new TripBuilder<PlannedType>(graph, truck.id, waypoints(graph, [lane.kioskNode])[0], isInstant(state), TRUCK_CORNER)
  const path = landsideRoute(graph, lane.kioskNode, holding.nodeId)
  trip.mark('TruckRoutingToHolding')
  trip.driveThrough(waypoints(graph, path).slice(1), driveOf(ctx))
  trip.mark('TruckAtHolding')
  const windows = trip.windows()
  const start = tripStart(ctx, truck, trip, windows)
  reserve(state, truck.id, windows, start)
  install(truck, trip, start)
  truck.nodeId = holding.nodeId
  scheduleNext(ctx, truck)
}

// ── exit ────────────────────────────────────────────────────────────────────

/** Plan the way out: forwards out of the stall, the roads, the outbound lane with the least wait. */
function planExit(ctx: EngineContext, truck: TruckState): void {
  const { state } = ctx
  const graph = graphOf(ctx)
  const stallNode = graph.stallNode[truck.stallId as string]
  let best: { trip: TripBuilder<PlannedType>; lane: GateLaneLayout; windows: WindowSpec[]; start: number } | null = null
  for (const lane of graph.outLanes) {
    const trip = new TripBuilder<PlannedType>(graph, truck.id, waypoints(graph, [stallNode])[0], isInstant(state), TRUCK_CORNER)
    trip.mark('TruckRoutingToExit')
    const path = landsideRoute(graph, stallNode, lane.kioskNode)
    // the truck backed in, so it drives out of the stall spur forwards, cab first (#455)
    trip.driveThrough(waypoints(graph, path).slice(1), driveOf(ctx))
    trip.dwell(processingTime(ctx, landsideOf(ctx.config).gate.outProcessingS))
    trip.mark('TruckGateOut')
    const rest = landsideRoute(graph, lane.kioskNode, lane.endNode)
    trip.driveThrough(waypoints(graph, rest).slice(1), driveOf(ctx))
    trip.mark('TruckDeparted')
    const windows = mergeWindows(trip.windows())
    // no need to look closer at a lane that is free later than the best so far
    if (best !== null && earliestStart(state, windows, state.now) >= best.start - 1e-9) continue
    const start = tripStart(ctx, truck, trip, windows, { leaves: true })
    if (best === null || start < best.start - 1e-9) best = { trip, lane, windows, start }
  }
  const chosen = best as NonNullable<typeof best>
  const reservations = reserve(state, truck.id, chosen.windows, chosen.start)
  install(truck, chosen.trip, chosen.start)
  truck.outLaneId = chosen.lane.id
  truck.nodeId = chosen.lane.endNode
  ctx.schedule('TruckRoutingToExit', chosen.start, { equipment: [truck.id] }, {
    truckId: truck.id,
    stallId: truck.stallId as string,
    laneId: chosen.lane.id,
    departAt: chosen.start,
    reservations,
  })
}

// ── the tractors of the rail terminal (#600, `trains.ts`) ───────────────────

/**
 * Send a tractor out of its bay: with the box on its trailer to a block that takes it (`way` in), or for a box of its train to the
 * block that has it (`way` out). It waits for a place at the block ends in the same line as the trucks, in its bay, off the road.
 */
export function sendTractor(ctx: EngineContext, truck: TruckState, trainId: string, containerId: string, way: 'in' | 'out'): void {
  const { state } = ctx
  const tractor = truck.tractor as RailTractorState
  tractor.box = { trainId, containerId }
  tractor.trips++
  state.containers[containerId].truckClaim = truck.id
  Object.assign(truck, {
    transaction: way === 'in' ? 'dropExport' : 'pickImport',
    legs: [{ kind: way === 'in' ? 'drop' : 'pick', purpose: way === 'in' ? 'export' : 'import', containerId, done: false }],
    status: 'waiting-for-stall',
    arrivedAt: state.now,
    stallAssignedAt: null,
    serviceStartedAt: null,
    interchangeDoneAt: null,
  } satisfies Partial<TruckState>)
  announcePicks(ctx, truck)
  dispatchPicks(ctx, truck)
  landside(state).stallWaiting.push(truck.id)
  pumpStalls(ctx)
}

/** A tractor is under the cassette: on with its trip. False when there is none to make any more. */
export function moveCassetteOn(ctx: EngineContext, truck: TruckState, trip: CassetteTrip): boolean {
  if (trip === 'place') planStallTrip(ctx, truck, truck.stallId as string)
  else if (trip === 'stand') planTrackTrip(ctx, truck)
  else if (rerouting(ctx, truck)) {
    const cassette = cassetteOf(truck) as NonNullable<RailTractorState['cassette']>
    const id = cassette.nextStallId as string
    cassette.nextStallId = null
    changeStall(ctx, truck, id)
    pumpStalls(ctx)
  } else {
    dropNextStall(ctx, truck)
    return false
  }
  return true
}

/** The place kept in another block is not needed any more: the block took the box after all. */
function dropNextStall(ctx: EngineContext, truck: TruckState): void {
  const cassette = cassetteOf(truck)
  if (!cassette?.nextStallId) return
  const id = cassette.nextStallId
  cassette.nextStallId = null
  leaveStall(ctx, truck, id)
}

/** Plan and reserve the way from a block end to the tractor's own bay, which nobody else uses. */
function planTrackTrip(ctx: EngineContext, truck: TruckState): void {
  const { state } = ctx
  const graph = graphOf(ctx)
  const { bayId } = truck.tractor as RailTractorState
  const stallId = truck.stallId as string
  const bay = graph.track!.bays.find((b) => b.id === bayId)!
  const trip = startTrip(ctx, truck.id, truck.nodeId)
  trip.mark('TruckRoutingToTrack')
  if (cassetteOf(truck)) {
    reverseIntoStall(ctx, trip, truck.nodeId, bayId, false)
    trip.dwell(LEAVE_CASSETTE_S)
  } else trip.driveThrough(waypoints(graph, landsideRoute(graph, truck.nodeId, bay.nodeId)).slice(1), driveOf(ctx))
  trip.mark('TruckAtTrack')
  const windows = trip.windows()
  const start = tripStart(ctx, truck, trip, windows)
  const reservations = reserve(state, truck.id, windows, start)
  install(truck, trip, start)
  truck.nodeId = bay.nodeId
  ctx.schedule('TruckRoutingToTrack', start, { equipment: [truck.id], containers: truck.carrying ? [truck.carrying] : undefined }, { truckId: truck.id, stallId, bayId, departAt: start, reservations })
}

/** The truck has driven out of its transfer stall: the next one may have it. */
function leaveStall(ctx: EngineContext, truck: TruckState, stallId: string): void {
  const stall = landside(ctx.state).stalls[stallId]
  if (stall.truckId === truck.id) stall.truckId = null
  pumpStalls(ctx)
  if (holdingOn(ctx)) pumpGate(ctx)
}

// ── jobs ────────────────────────────────────────────────────────────────────

/** True while the truck stands at its stall with a free chassis for a pick (every drop leg is done). */
export function truckReadyForPick(state: SimState, job: AscJob): boolean {
  const truck = state.trucks[job.truckId ?? '']
  if (!truck || (truck.status !== 'at-stall' && truck.status !== 'being-served')) return false
  if (truck.carrying !== null) return false
  return truck.legs.every((l) => l.kind !== 'drop' || l.done)
}

/** TT-R17 [A]: an ASC only starts an early retrieval when the truck is at most this many seconds from its stall (bounds the hover). */
export const PRE_RETRIEVAL_MAX_LEAD_S = 150

/** TT-R17: the ascDispatch strategy `pre-retrieval` is selected, so the dispatch may start pick retrievals before the truck is at its stall. */
export function preRetrievalOn(config: EngineContext['config']): boolean {
  return config.decisions?.points?.ascDispatch?.strategy === 'pre-retrieval'
}

/** When the truck is planned to stand in its stall (TruckAtStall), or null before its trip is planned or once it is there. */
export function truckStallEta(state: SimState, truckId: string | undefined): number | null {
  return state.trucks[truckId ?? '']?.plan.find((p) => p.type === 'TruckAtStall')?.at ?? null
}

/**
 * TT-R17: a pick retrieval that may start before the truck stands in its stall: the stall is reserved and the trip planned
 * (`stallId` set, TruckAtStall planned), the truck is within `PRE_RETRIEVAL_MAX_LEAD_S` of arriving, its chassis is empty and
 * it has nothing to drop (a dual transaction drops first, so it never qualifies).
 */
export function earlyPickReady(state: SimState, job: AscJob): boolean {
  const truck = state.trucks[job.truckId ?? '']
  if (!truck || job.stallId === undefined || truck.stallId !== job.stallId || truck.carrying !== null) return false
  if (truck.legs.some((l) => l.kind === 'drop')) return false
  const eta = truckStallEta(state, truck.id)
  return eta !== null && eta - state.now <= PRE_RETRIEVAL_MAX_LEAD_S
}

function newJobId(state: SimState): string {
  return `A${++state.nextAscJob}`
}

/** The truck stands in its stall: its drop legs and pick legs become ASC work. */
function startInterchange(ctx: EngineContext, truck: TruckState): void {
  const { state } = ctx
  if (gateAreaOn(state)) {
    startHandover(ctx, truck)
    return
  }
  const blocks = new Set<string>()
  const stall = landside(state).stalls[truck.stallId as string]
  for (const leg of truck.legs) {
    if (leg.kind !== 'drop') continue
    const job: AscJob = {
      id: newJobId(state),
      blockId: stall.blockId,
      containerId: leg.containerId,
      wtpPadId: '',
      vesselId: leg.vesselId ?? state.containers[leg.containerId].vesselId,
      allocation: 'waiting',
      yardSlotId: null,
      claimSeq: null,
      cleared: true,
      ascId: null,
      stallId: stall.id,
      truckId: truck.id,
    }
    state.ascJobs[job.id] = job
    blocks.add(job.blockId)
  }
  for (const b of blocks) pumpAllocation(ctx, b)
  for (const b of blocks) maybeDispatchAsc(ctx, b)
  maybeDispatchAsc(ctx, stall.blockId) // pick legs: their retrieval jobs were created at arrival and wait for the chassis
}

/** Pick legs become retrieval jobs on arrival, so the ASC can dig the box out (rehandles) while the truck is still at the gate. */
function announcePicks(ctx: EngineContext, truck: TruckState): void {
  const { state } = ctx
  for (const leg of truck.legs) {
    if (leg.kind !== 'pick') continue
    const box = state.containers[leg.containerId]
    const job: AscJob = {
      id: newJobId(state),
      blockId: blockOfSlot(box.custody.id),
      containerId: box.id,
      wtpPadId: '',
      vesselId: box.vesselId,
      allocation: 'claimed',
      yardSlotId: box.custody.id,
      claimSeq: null,
      cleared: true,
      ascId: null,
      kind: 'retrieve',
      truckId: truck.id,
      ...(gateAreaOn(state) ? { landPad: true as const } : {}),
    }
    state.ascJobs[job.id] = job
  }
}

/** A leg of the truck is finished (the ASC lifted the box off, or set it on the chassis). */
export function legDone(ctx: EngineContext, truckId: string, containerId: string): void {
  const { state } = ctx
  const truck = state.trucks[truckId]
  const leg = truck.legs.find((l) => l.containerId === containerId) as TruckLeg
  leg.done = true
  if (!truck.tractor) counters(state)[leg.kind === 'drop' ? 'boxesDropped' : 'boxesPicked']++
  if (leg.kind === 'drop') delete state.containers[containerId].truckClaim // the box is in the yard now: other trucks may collect it later
  if (truck.legs.every((l) => l.done)) {
    // #577: a carrier still stands over the trailer: the truck may go once it has driven clear (`truckPlaceCleared`)
    if (!placeBusy(state, truck.stallId as string)) finishInterchange(ctx, truck)
  }
}

function finishInterchange(ctx: EngineContext, truck: TruckState): void {
  const { state } = ctx
  truck.interchangeDoneAt = state.now
  const serviceS = state.now - (truck.atStallAt as number)
  if (!truck.tractor) counters(state).serviceSumS += serviceS
  ctx.schedule('TruckInterchangeDone', state.now, { equipment: [truck.id] }, { truckId: truck.id, stallId: truck.stallId as string, serviceS: r3(serviceS) })
}

/** #577: the carrier that worked the truck at `placeId` has driven clear of its trailer. */
export function truckPlaceCleared(ctx: EngineContext, placeId: string): void {
  const truck = ctx.state.trucks[landside(ctx.state).stalls[placeId]?.truckId ?? '']
  if (truck && truck.atStallAt !== null && truck.interchangeDoneAt === null && truck.legs.every((l) => l.done)) finishInterchange(ctx, truck)
}

/** The booking of a truck where drivers stray from theirs (#658), else undefined: elsewhere the book stays as it was made. */
function bookingOf(state: SimState, id: string | undefined): Appointment | undefined {
  const book = state.landside?.appointments
  return book?.maxLateS === undefined || id === undefined ? undefined : book.list.find((a) => a.id === id)
}

export const landsideReactors: ReactorMap = {
  /** Start the arrival process. */
  ScenarioStarted: (_e, ctx) => {
    const { state } = ctx
    if (state.subsystems.landside === 'off') return
    if (landsideOf(ctx.config).appointments) {
      // TT-R15: appointment windows replace the Poisson arrivals; every booking is one arrival at its time
      const plan = planAppointments(ctx.config, () => landsideRandom(state), jobSupply(ctx))
      landside(state).appointments = { windowS: appointmentWindowS(ctx.config), capPerWindow: plan.capPerWindow, windows: plan.windows, rejected: plan.rejected, list: plan.appointments }
      let arrivals: { appointment: Appointment; arriveAtS: number | null }[] = plan.appointments.map((appointment) => ({ appointment, arriveAtS: appointment.arriveAtS }))
      if (driversStray(ctx.config)) {
        // #658: a stream of its own, so the plan and every later draw stay as they are
        let rng = streamSeedState(state.rng.seed, 'attendance')
        arrivals = attendancePlan(ctx.config, plan.appointments, () => {
          const [value, next] = nextRandom(rng)
          rng = next
          return value
        })
        landside(state).appointments!.maxLateS = landsideOf(ctx.config).appointments!.maxLateS ?? 0
      }
      for (const { appointment: a, arriveAtS } of arrivals) if (arriveAtS !== null) ctx.schedule('TruckArrivalDue', arriveAtS, {}, { transaction: a.transaction, appointmentId: a.id })
    } else {
      const next = nextPoissonArrival(ctx, 0)
      if (next !== null) ctx.schedule('TruckArrivalDue', next, {}, {})
    }
    for (const s of landsideOf(ctx.config).scripted ?? []) ctx.schedule('TruckArrivalDue', s.atS, {}, { transaction: s.transaction })
  },

  /** The arrival process fired: draw the truck's transaction from today's demand, create it and its boxes. */
  TruckArrivalDue: (e, ctx) => {
    const { state } = ctx
    const ls = landside(state)
    const script = ls.truckScript
    const same = script?.draws[script.at]
    // its export still comes when the import it was to take back is not there
    const errand = same?.transaction === 'dual' && !feasibleKinds(ctx).dual ? 'dropExport' : same?.transaction
    const plan = drawTransaction(ctx, errand ?? e.payload.transaction)
    if (same) ls.rngState = same.rngState
    const rngState = ls.rngState
    const booking = bookingOf(state, e.payload.appointmentId)
    if (booking) booking.arrivedAtS = e.t
    const id = truckId(++ls.nextTruck)
    const legs = makeLegs(ctx, id, plan.transaction, same && script)
    const picks = legs.filter((l) => l.kind === 'pick').map((l) => l.containerId)
    if (script && same) {
      script.at++
      if (plan.transaction !== same.transaction) script.otherErrand++
      else if (picks.some((p) => !same.picks.includes(p))) script.otherBox++
    }
    const graph = graphOf(ctx)
    const truck: TruckState = {
      id,
      transaction: plan.transaction,
      legs,
      status: 'queued',
      arrivedAt: e.t,
      queueIndex: ls.queue.length,
      laneId: null,
      outLaneId: null,
      stallId: null,
      holdingId: null,
      holdingAt: null,
      heldOutside: false,
      nodeId: graph.gate.queueHeadNode,
      carrying: legs.find((l) => l.kind === 'drop')?.containerId ?? null,
      gateStartedAt: null,
      gateInAt: null,
      stallAssignedAt: null,
      booked: e.payload.appointmentId !== undefined,
      ...(booking ? { appointment: { id: booking.id, windowIndex: booking.windowIndex } } : {}),
      driveS: 0,
      driveSince: null,
      atStallAt: null,
      serviceStartedAt: null,
      interchangeDoneAt: null,
      motion: [],
      plan: [],
    }
    state.trucks[id] = truck
    ls.queue.push(id)
    const k = counters(state)
    k.transactions[plan.transaction]++
    if (plan.fallback) k.fallbacks++
    k.gateQueueMax = Math.max(k.gateQueueMax, ls.queue.length)
    const others = ls.queue.map((other) => state.trucks[other]).filter((t) => t !== truck)
    const queued = others.filter((t) => !t.promoted)
    // a promoted truck has no slot, but it may still stand where the road starts
    truck.motion = arrivalDrive(graph, queued.length, queueDrive(ctx, id, [...trucksInLane(state), ...queued.slice(-1), ...others.filter((t) => t.promoted)]))
    const infos: TruckLegInfo[] = legs.map((l) => ({
      kind: l.kind,
      purpose: l.purpose,
      containerId: l.containerId,
      size: state.containers[l.containerId].size,
      ...(l.vesselId ? { vesselId: l.vesselId } : {}),
      ...(l.slotId ? { slotId: l.slotId } : {}),
    }))
    ctx.schedule('TruckArrived', e.t, { equipment: [id], containers: legs.map((l) => l.containerId) }, {
      truckId: id,
      transaction: plan.transaction,
      legs: infos,
      queueLength: ls.queue.length,
      ...(plan.fallback ? { fallback: true as const } : {}),
      ...(e.payload.appointmentId ? { appointmentId: e.payload.appointmentId } : {}),
      ...(booking ? { windowIndex: booking.windowIndex } : {}),
    })
    // the next arrival of the Poisson process (scripted trucks were scheduled at the start)
    if (e.payload.transaction === undefined && !landsideOf(ctx.config).appointments) {
      const drawn = nextPoissonArrival(ctx, e.t)
      const next = same?.nextS === undefined ? drawn : same.nextS
      if (next !== null) ctx.schedule('TruckArrivalDue', next, {}, {})
      ls.truckRecord?.push({ transaction: plan.transaction, picks, rngState, nextS: next })
    } else ls.truckRecord?.push({ transaction: plan.transaction, picks, rngState })
  },

  TruckArrived: (e, ctx) => {
    const truck = ctx.state.trucks[e.payload.truckId]
    announcePicks(ctx, truck)
    for (const b of new Set(Object.values(ctx.state.ascJobs).filter((j) => j.truckId === truck.id).map((j) => j.blockId))) maybeDispatchAsc(ctx, b)
    pumpGate(ctx)
  },

  DecisionResolved: (e, ctx) => {
    if (e.payload.decisionPoint === 'gateLaneAssignment') resolveLane(ctx, e.payload.request.truckId, e.payload.reply.laneId)
    else if (e.payload.decisionPoint === 'transferStallSelection') resolveStall(ctx, e.payload.request.truckId, e.payload.reply.stallId)
  },

  TruckGateStarted: (e, ctx) => {
    const truck = ctx.state.trucks[e.payload.truckId]
    const book = ctx.state.landside?.appointments
    const booking = bookingOf(ctx.state, truck.appointment?.id)
    if (booking) booking.gateStartedAtS = e.t
    // TT-R18: a booked truck is delayed when it passes the gate after the end of its window
    if (truck.booked && book && e.t >= ((truck.appointment?.windowIndex ?? Math.floor(truck.arrivedAt / book.windowS)) + 1) * book.windowS) counters(ctx.state).appointmentsDelayed++
    scheduleNext(ctx, truck)
    pumpGate(ctx) // another lane may be free for the next truck
  },

  /** Processed: the truck is in. It now needs a stall. */
  TruckGateIn: (e, ctx) => {
    const { state } = ctx
    const truck = advance(ctx, e)
    truck.gateInAt = e.t
    landside(state).inLanes[e.payload.laneId].processed++
    const kIn = counters(state)
    kIn.trucksIn++
    kIn.gateProcSumS += e.payload.processingS
    kIn.gateProcMaxS = Math.max(kIn.gateProcMaxS, e.payload.processingS)
    const ls = landside(state)
    if (gateAreaOn(state)) dispatchPicks(ctx, truck) // #577: through the gate: the block may start digging its box out
    if (holdingOn(ctx)) {
      // TT-R16: the stall was reserved before the gate (go to it) or a holding position was (go and wait there)
      if (truck.stallId !== null) {
        planStallTrip(ctx, truck, truck.stallId)
      } else planHoldingTrip(ctx, truck)
      return
    }
    ls.stallWaiting.push(truck.id)
    if (!landsideHasFreeStall(ctx)) ctx.schedule('TruckWaitingForStall', e.t, { equipment: [truck.id] }, { truckId: truck.id })
    pumpStalls(ctx)
  },

  TruckWaitingForStall: () => {},

  /** A truck that passed a blocked gate head has reached the head of the queue (TT-208): it may take a lane now. */
  TruckReachedGateHead: (_e, ctx) => pumpGate(ctx),

  TruckStallAssigned: (e, ctx) => scheduleNext(ctx, ctx.state.trucks[e.payload.truckId]),

  TruckStallReserved: () => {},

  TruckHoldingAssigned: () => {},

  TruckHeldOutside: () => {},

  /** The truck leaves the kiosk for its holding position: the lane is free for the next truck. */
  TruckRoutingToHolding: (e, ctx) => {
    const { state } = ctx
    const truck = advance(ctx, e)
    driveStep(state, truck, 1, true)
    landside(state).inLanes[e.payload.laneId].truckId = null
    pumpGate(ctx)
  },

  /** The truck stands in its holding position (off every road) and waits for a stall. */
  TruckAtHolding: (e, ctx) => {
    const truck = advance(ctx, e)
    driveStep(ctx.state, truck, -1, true)
    truck.holdingAt = e.t
    landside(ctx.state).stallWaiting.push(truck.id)
    pumpStalls(ctx)
  },

  /** The truck leaves the kiosk: the lane is free for the next truck. */
  TruckRoutingToStall: (e, ctx) => {
    const { state } = ctx
    const truck = advance(ctx, e)
    const ls = landside(state)
    driveStep(state, truck, 1, true)
    const lane = e.payload.laneId === null ? undefined : ls.inLanes[e.payload.laneId]
    if (lane?.truckId === truck.id) lane.truckId = null
    if (truck.holdingId !== null) {
      touchHolding(state)
      // driving out of the holding position frees it for the next admission
      ls.holding[truck.holdingId].truckId = null
      truck.holdingId = null
    }
    pumpGate(ctx)
  },

  /** The truck is at its stall's set-up point (#455): it pauses to line up, then reverses in. */
  TruckReversingIntoStall: (e, ctx) => {
    advance(ctx, e)
  },

  TruckAtStall: (e, ctx) => {
    const truck = advance(ctx, e)
    driveStep(ctx.state, truck, -1, true)
    truck.atStallAt = e.t
    if (Object.values(ctx.state.ascJobs).some((j) => j.truckId === truck.id && j.ascId !== null)) {
      // TT-R17: the box was fetched ahead of the truck, so service starts at once and the stall wait is zero
      truck.serviceStartedAt = e.t
      truck.status = 'being-served'
      if (!truck.tractor) counters(ctx.state).stallWaitCount++
    }
    leaveCassette(ctx, truck)
    startInterchange(ctx, truck)
  },

  /** An ASC job for the truck was assigned: the stall wait ends when the first one starts. */
  AscJobAssigned: (e, ctx) => {
    const truckId = e.payload.truckId
    if (!truckId) return
    const { state } = ctx
    const truck = state.trucks[truckId]
    if (truck.serviceStartedAt !== null) return
    if (e.payload.early) return // TT-R17: the ASC fetches the box ahead of the truck; service starts when the truck is at its stall
    truck.serviceStartedAt = e.payload.departAt
    truck.status = 'being-served'
    if (truck.tractor) return
    const waited = e.payload.departAt - (truck.atStallAt as number)
    const k = counters(state)
    k.stallWaitSumS += waited
    k.stallWaitMaxS = Math.max(k.stallWaitMaxS, waited)
    k.stallWaitCount++
  },

  /** #577: a land-side carrier took a box of the truck: the wait at its place ends when the first one sets off. */
  LandCarrierAssigned: (e, ctx) => {
    const { state } = ctx
    if (e.payload.truckId === null) return // a train's box (#564)
    const truck = state.trucks[e.payload.truckId]
    if (truck.serviceStartedAt !== null) return
    truck.serviceStartedAt = e.payload.departAt
    truck.status = 'being-served'
    const waited = e.payload.departAt - (truck.atStallAt as number)
    const k = counters(state)
    k.stallWaitSumS += waited
    k.stallWaitMaxS = Math.max(k.stallWaitMaxS, waited)
    k.stallWaitCount++
  },

  /** The ASC lifted the box off the chassis. */
  AscPickedFromTruck: (e, ctx) => {
    const truck = ctx.state.trucks[e.payload.truckId]
    truck.carrying = null
    legDone(ctx, truck.id, e.payload.containerId)
  },

  /** The ASC set the box on the chassis. */
  AscDroppedAtStall: (e, ctx) => {
    const truck = ctx.state.trucks[e.payload.truckId]
    if (truck.atStallAt === null) throw new Error(`${truck.id}: ${e.payload.containerId} set down on a chassis that is not at its stall`)
    truck.carrying = e.payload.containerId
    legDone(ctx, truck.id, e.payload.containerId)
  },

  /** Every leg is done: plan the way out (the stall is released when the truck leaves it). */
  TruckInterchangeDone: (e, ctx) => {
    const truck = ctx.state.trucks[e.payload.truckId]
    if (cassetteOf(truck)) {
      truck.status = 'waiting-for-tractor'
      dropNextStall(ctx, truck)
      requestTractor(ctx, truck, 'stand')
    } else if (truck.tractor) planTrackTrip(ctx, truck)
    else planExit(ctx, truck)
  },

  TruckRoutingToTrack: (e, ctx) => {
    const truck = advance(ctx, e)
    truck.stallId = null
    truck.atStallAt = null
    leaveStall(ctx, truck, e.payload.stallId)
  },

  TruckRoutingToExit: (e, ctx) => {
    const { state } = ctx
    const truck = advance(ctx, e)
    driveStep(state, truck, 1, false)
    leaveStall(ctx, truck, e.payload.stallId)
  },

  TruckGateOut: (e, ctx) => {
    const { state } = ctx
    const truck = advance(ctx, e)
    driveStep(state, truck, -1, false)
    const k = counters(state)
    k.trucksOut++
    k.driveSumS += truck.driveS
    k.driveMaxS = Math.max(k.driveMaxS, truck.driveS)
    const totalS = e.t - truck.arrivedAt
    k.totalTurnSumS += totalS
    k.totalTurnMaxS = Math.max(k.totalTurnMaxS, totalS)
    k.turnSumS += e.payload.turnS
    k.turnMaxS = Math.max(k.turnMaxS, e.payload.turnS)
  },

  TruckDeparted: (e, ctx) => {
    const { state } = ctx
    const truck = advance(ctx, e)
    // boxes collected leave the terminal with the truck
    for (const leg of truck.legs)
      if (leg.kind === 'pick') {
        delete state.containers[leg.containerId].truckClaim
        ctx.transferCustody(leg.containerId, { kind: 'external', id: truck.id })
      }
    delete state.trucks[truck.id]
    if (state.landside && truck.outLaneId) (state.landside.lastDepartureByLane ??= {})[truck.outLaneId] = state.now
  },

  /** A box stacked in the yard becomes collectable (imports and empties) once its dwell has elapsed. */
  AscStacked: (e, ctx) => {
    const { state } = ctx
    if (state.landside === null || e.payload.rehandle) return
    const box = state.containers[e.payload.containerId]
    if (box.pickupReadyAt !== undefined) return
    const first = box.custodyHistory[0].owner.kind
    const collectable = first === 'truck' || first === 'wagon' ? !box.full : box.onwardVesselId === undefined
    if (!collectable) return
    const cfg = landsideOf(ctx.config)
    box.pickupReadyAt = e.t + sampleDwell(cfg.importDwell, () => landsideRandom(state))
  },
}

function landsideHasFreeStall(ctx: EngineContext): boolean {
  return Object.values(landside(ctx.state).stalls).some((s) => s.truckId === null)
}
