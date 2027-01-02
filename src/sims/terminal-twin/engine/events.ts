/**
 * Event envelope and event catalogue.
 *
 * Every happening in the engine is an event with a common envelope. To add an
 * event type, add an entry to `EventPayloads`; `EngineEvent` and the
 * reactor/subscriber types pick it up automatically.
 */
import type { DecisionPointId, DecisionReplies, DecisionRequests } from './decisions/types'
import type { BayTransfer, BayTransferProblem } from './cranePlan/types'
import type { MotionSegment } from './kinematics'
import type { Reservation } from './reservations'
import type { CustodyRef, WorkPackageKind } from './state'
import type { ContainerSize, TruckTransactionKind } from '../scenario/types'

/** Common payload of the SHC trip phase events. `segments` = the motion that led up to the event. */
export interface ShcPhasePayload {
  shcId: string
  jobId: string
  containerId: string
  segments: MotionSegment[]
}

/** Common payload of the ASC job phase events. `segments` = the motion that led up to the event. */
export interface AscPhasePayload {
  ascId: string
  blockId: string
  jobId: string
  containerId: string
  segments: MotionSegment[]
}

/** Common payload of the land-side carriers' trip events (#577). `segments` = the motion that led up to the event. */
export interface LandCarrierPhasePayload {
  carrierId: string
  jobId: string
  /** Null for a train's box (#564). */
  truckId: string | null
  containerId: string
  segments: MotionSegment[]
}

/** A truck's leg as announced on arrival (see `TruckLeg` in state.ts). */
export interface TruckLegInfo {
  kind: 'drop' | 'pick'
  purpose: 'export' | 'import' | 'empty'
  containerId: string
  size: ContainerSize
  vesselId?: string
  /** An export box booked to a new slot of the vessel's bay plan on arrival (legacy or pre-filled start, V11-14). */
  slotId?: string
}

/** Ids of the domain objects an event involves (for filtering and `why`). */
export interface EventSubjects {
  containers?: string[]
  equipment?: string[]
  vessels?: string[]
  jobs?: string[]
}

export interface EventEnvelope<T extends string, P> {
  /** Unique id, assigned when the event is scheduled. */
  id: number
  /** Processing order (0-based), assigned when the event is processed. */
  seq: number
  /** Sim time in seconds from scenario start. */
  t: number
  type: T
  /** Id of the event whose processing scheduled this one (null for roots). */
  causedBy: number | null
  subjects: EventSubjects
  payload: P
}

/**
 * Payload convention for equipment events: `segments` is the motion that
 * LED UP TO this event (planned when the event was scheduled), so
 * `t === max(segments.t1) + fixed handling time`. The live plan is also
 * kept in state (e.g. `StsState.motion`) for renderers.
 *
 * Decision events are unions with one variant per decision point, so
 * `request` / `reply` narrow on `payload.decisionPoint`.
 */

/** A decision request was sent to its handler (see `engine/decisions/`). */
export type DecisionRequestedPayload = {
  [K in DecisionPointId]: {
    correlationId: string
    decisionPoint: K
    version: number
    request: DecisionRequests[K]
    /** Set for a decision asked in the pre-run phase, before the scenario starts (the pre-filled yard). */
    preRun?: true
  }
}[DecisionPointId]

/** A decision's reply reached the engine; the waiting equipment acts on it. */
export type DecisionResolvedPayload = {
  [K in DecisionPointId]: {
    correlationId: string
    decisionPoint: K
    version: number
    /** ok = the handler's reply; fallback = the fallback strategy's reply after a DecisionFailed. */
    outcome: 'ok' | 'fallback'
    /** "strategy:<name>", "custom", "external" or "fallback:<name>". */
    handler: string
    request: DecisionRequests[K]
    reply: DecisionReplies[K]
    /** Set for a pre-run decision (see DecisionRequested). */
    preRun?: true
    /**
     * Measured wall latency of the reply in ms (injected delay plus the time an async handler took).
     * Absent when it was 0, so runs without latency keep their logs byte for byte. After a timeout or
     * error it is the wait before the engine gave up, carried by the fallback's DecisionResolved.
     */
    wallLatencyMs?: number
    /** #666: the host answers this decision point itself (`externalDecisions`), so the reply, or its fallback, is checked again when it is applied. */
    external?: true
  }
}[DecisionPointId]

export interface EventPayloads {
  ScenarioStarted: { scenario: string; seed: number }
  /** The vessel reached the port; it asks for a berth (berthAllocation). */
  VesselArrived: { vesselId: string }
  /** No berth was free on arrival: the vessel waits at anchorage until one is allocated. */
  VesselAtAnchorage: { vesselId: string }
  /** Berth allocated: the quay stretch is taken from now; mooring starts. */
  BerthAllocated: { vesselId: string; berthX: number; anchorageWaitS: number }
  /** All fast: the crane split is asked next. */
  VesselBerthed: { vesselId: string; berthX: number }
  /**
   * The STS takes its next box (two for a twin-20 lift) and moves to it:
   * gantry to the bay (rail reserved), trolley out, hoist down, lock.
   */
  StsMoveStarted: { stsId: string; vesselId: string; containerIds: string[]; segments: MotionSegment[] }
  /** #663, injected: give one whole bay that nobody has touched to the neighbouring crane (`cranePlan/transfer.ts`). */
  CraneBayTransferRequested: BayTransfer
  CraneBayTransferred: BayTransfer & { packageIds: string[] }
  /** The plan moved on before the request was handled: nothing changed. */
  CraneBayTransferRejected: BayTransfer & { reason: BayTransferProblem }
  /** The STS cannot gantry to its next bay yet: a neighbouring crane is in the way. */
  StsWaitingForRail: { stsId: string; targetX: number; blockedBy: string }
  /** A free STS gantries out of a neighbour's way. */
  StsRepositionStarted: { stsId: string; toX: number }
  StsRepositionCompleted: { stsId: string; gantryX: number; segments: MotionSegment[] }
  /**
   * Boom mode real (#298): the STS starts a boom transition. A raise first hoists the spreader to its top and parks
   * the trolley; the boom then turns to `toDeg` (stowed for a raise, working for a lower). No gantry travel meanwhile.
   */
  StsBoomStarted: { stsId: string; op: 'raise' | 'lower'; toDeg: number; segments: MotionSegment[] }
  /** The boom reached its angle (`boomDeg`). */
  StsBoomCompleted: { stsId: string; op: 'raise' | 'lower'; boomDeg: number }
  /**
   * Boom mode real with `canGantryWithBoomRaised` false (#302): the gantry move to `targetX` would cross the
   * superstructure of `vesselId` that the lowered boom cannot clear, so the crane stays where it is.
   */
  StsGantryBlocked: { stsId: string; vesselId: string; targetX: number }
  /**
   * Spreader locked: custody vessel slot → STS. A twin-20 lift picks a
   * second box (`twin`) in the same cycle.
   */
  StsPicked: {
    stsId: string
    containerId: string
    from: CustodyRef
    twin?: { containerId: string; from: CustodyRef }
    segments: MotionSegment[]
  }
  /**
   * Box released on an STS ground position: custody STS → ground position. The two boxes of a twin lift land together:
   * two of these at one time, the fore box first, on the two halves of one lane.
   */
  StsGrounded: {
    stsId: string
    containerId: string
    groundPositionId: string
    /** X along the quay where the box was set down (gantry ± twin-20 offset). */
    x: number
    segments: MotionSegment[]
  }
  /** The ground-position decision returned no position; the STS holds the box and idles. */
  StsWaitingForGroundPosition: { stsId: string; containerId: string }
  /** A ground position freed up; the waiting STS asks for one again. */
  /** Back-off timer of a ground-position wait; a no-op unless the crane still waits since `waitSince`. */
  StsGroundPositionWaitBackoff: { stsId: string; containerId: string; waitSince: number }
  StsGroundPositionWaitEnded: { stsId: string; containerId: string; waitedS: number }
  /**
   * The SHC dispatch reply claimed a job: the whole trip (pickup, drop at the
   * WTP pad, clearing) is planned and its conflict zones reserved. The SHC
   * departs at `departAt` (later than now if a zone is busy).
   */
  ShcJobAssigned: {
    shcId: string
    jobId: string
    containerId: string
    groundPositionId: string
    wtpPadId: string
    departAt: number
    distanceM: number
    reservations: Reservation[]
  }
  /**
   * An external dispatch reply (#666), or its fallback, named work that is no longer as it was offered, so nothing was
   * assigned. `ask-again`: other jobs are on offer, and a new request follows. `wait`: the SHC idles until something changes.
   */
  ShcDispatchStale: {
    shcId: string
    correlationId: string
    jobId: string
    /** The other box of the pair the reply asked for. */
    twinJobId?: string
    /** `job-taken`: another SHC has the job. `no-access`: the way to it is not free now. `pair-broken`: the other box cannot come along any more. */
    reason: 'job-taken' | 'no-access' | 'pair-broken'
    next: 'ask-again' | 'wait'
  }
  ShcRoutingEmpty: ShcPhasePayload
  ShcPositioningAtPickup: ShcPhasePayload
  ShcLocking: ShcPhasePayload
  /** Spreader locked: custody ground position → SHC; the ground position is free again. */
  ShcPicked: ShcPhasePayload & { groundPositionId: string; /** Twin carry: the aft box, lifted together with this one. */ twin?: { jobId: string; containerId: string; groundPositionId: string } }
  ShcRoutingLoaded: ShcPhasePayload
  ShcPositioningAtDropoff: ShcPhasePayload
  ShcLowering: ShcPhasePayload
  ShcUnlocking: ShcPhasePayload
  /** Box released on the WTP pad: custody SHC → WTP pad. */
  ShcDroppedAtWtp: ShcPhasePayload & { wtpPadId: string; /** Twin carry: the aft box, set down together with this one on the pad's other half. */ twin?: { jobId: string; containerId: string; wtpPadId: string } }
  /** The SHC reversed clear of the pad and is available. */
  ShcCleared: ShcPhasePayload & { nodeId: string; twin?: { jobId: string; containerId: string } }
  /** An idle SHC heads for its parking spot. */
  ShcRoutingToParking: {
    shcId: string
    departAt: number
    reservations: Reservation[]
    /** TT-R13: the drive is a pre-dispatch to the queue area `areaId`, where a box is predicted ready at `readyAt`. */
    predicted?: { areaId: string; readyAt: number; source: 'sts' | 'asc' }
  }
  ShcParked: { shcId: string; nodeId: string; segments: MotionSegment[] }
  /**
   * The SHC reached a queue spot (TT-R12) and waits there: loaded (a box, waiting for a free WTP pad) or empty
   * (waiting for work, chained dispatch).
   */
  ShcQueued: { shcId: string; nodeId: string; areaId: string; jobId: string | null; loaded: boolean; segments: MotionSegment[] }
  /** A queued SHC with a box got a pad: its loaded trip from the queue spot is planned (it departs at `departAt`). */
  ShcQueueDeparted: { shcId: string; jobId: string; wtpPadId: string; nodeId: string; departAt: number; distanceM: number; reservations: Reservation[] }
  /**
   * The ASC took the oldest stackable box (allocated, SHC cleared): the whole
   * cycle (pad, lift, slot, set down) is planned and the pad zone reserved.
   * The ASC departs at `departAt` (later than now if the pad zone is busy).
   */
  AscJobAssigned: {
    ascId: string
    blockId: string
    jobId: string
    containerId: string
    wtpPadId: string
    yardSlotId: string
    departAt: number
    reservations: Reservation[]
    /** Twin-ASC blocks: seconds the departure waits for the other ASC's rail segments. */
    railWaitS?: number
    /** The job is a rehandle (TT-12): `yardSlotId` is the blocker's slot, `targetSlotId` where it goes. */
    rehandle?: true
    targetSlotId?: string
    /** Truck interchange (TT-13): the stall and truck the job serves (`wtpPadId` is empty then). */
    stallId?: string
    truckId?: string
    /** TT-R17: the pick retrieval starts before the truck stands in its stall (pre-retrieval); present only then. */
    early?: true
  }
  /**
   * Twin-ASC blocks: the ASC steps aside along the rail so the other ASC can
   * do its job. It heads for `toZ` at `departAt` and is ready again (AscReady)
   * when it gets there.
   */
  AscYieldAssigned: {
    ascId: string
    blockId: string
    /** The ASC that needs the room. */
    forAscId: string
    toZ: number
    departAt: number
    reservations: Reservation[]
  }
  /**
   * An export retrieval found its box buried (TT-12): `blockerIds` (top first) stand on it, so
   * each is rehandled to another slot of the block before the productive move. A rehandleTarget
   * decision follows for the top blocker, and for each next one when the previous move is done.
   */
  RehandleRequired: { blockId: string; jobId: string; containerId: string; yardSlotId: string; blockerIds: string[] }
  /** Spreader up, gantry and trolley heading for the WTP pad. */
  AscRoutingToPad: AscPhasePayload
  /** Over the pad; the hoist lowers the spreader onto the box. */
  AscPositioningAtPad: AscPhasePayload
  /** Spreader on the box; twist-locks closing. */
  AscLocking: AscPhasePayload
  /** Box locked and ready to lift: custody WTP pad → ASC; the pad is free. */
  AscPicked: AscPhasePayload & { wtpPadId: string }
  /** Box up; gantry and trolley heading for the slot. */
  AscRoutingToSlot: AscPhasePayload
  /** Over the slot; the hoist lowers the box onto the stack. */
  AscPositioningAtSlot: AscPhasePayload
  /** Box on the stack; twist-locks opening. */
  AscUnlocking: AscPhasePayload
  /** Box released in its slot: custody ASC → yard slot. */
  AscStacked: AscPhasePayload & { yardSlotId: string; /** A rehandle (TT-12): a blocker set down in its new slot, not a productive move. */ rehandle?: true }
  /** Spreader back at travel height: the ASC is available for its next box. */
  AscReady: { ascId: string; blockId: string; segments: MotionSegment[] }
  /** #664, injected: take a yard crane of a twin block out of service for `durationS`, once it has finished what it is doing. */
  AscOutageRequested: { ascId: string; durationS: number; divert: boolean }
  /** The crane stands still and holds its place on the rail until `until`. */
  AscOutageStarted: { ascId: string; blockId: string; until: number }
  AscOutageEnded: { ascId: string; blockId: string }
  /** An STS load pick from a WTP pad by an SHC: custody WTP pad → SHC; the pad is free. */
  ShcPickedAtWtp: ShcPhasePayload & { wtpPadId: string }
  /** Export box released on an STS ground position: custody SHC → ground position. */
  ShcDroppedAtGround: ShcPhasePayload & { groundPositionId: string; x: number },
  // ── landside (TT-13) ─────────────────────────────────────────────────────
  /**
   * The truck arrival process fired (hourly Poisson profile, or a scripted truck with `transaction`): the truck's
   * transaction is drawn from the demand the terminal can serve now, then `TruckArrived` follows.
   */
  TruckArrivalDue: { transaction?: TruckTransactionKind; appointmentId?: string }
  /**
   * A truck reached the gate and joined the queue. `transaction` is what it came for; each leg names its box (a drop
   * brings a new box that rides the chassis, a pick collects a box that is in the yard with its dwell elapsed).
   * `fallback` = the drawn transaction could not be served (no eligible box or vessel) and it came to drop an empty.
   * `windowIndex` = the window it booked, sent only where drivers stray from their booking (#658); elsewhere it is the one it came in.
   */
  TruckArrived: { truckId: string; transaction: TruckTransactionKind; legs: TruckLegInfo[]; queueLength: number; fallback?: true; appointmentId?: string; windowIndex?: number }
  /** The gateLaneAssignment decision gave the head of the queue a free inbound lane; it drives to the kiosk. */
  TruckGateStarted: { truckId: string; laneId: string; queueWaitS: number; queueLength: number }
  /** Gate processing is done (the truck is in); a transfer stall is allocated next. */
  TruckGateIn: { truckId: string; laneId: string; processingS: number; segments: MotionSegment[] }
  /**
   * Stall admission (TT-R16): the transferStallSelection decision reserved `stallId` for the head of the gate queue before
   * the truck is sent through the gate. The trip to it is planned at gate-in (`TruckStallAssigned`).
   */
  TruckStallReserved: { truckId: string; stallId: string; blockId: string }
  /** Stall admission (TT-R16): no stall can take the head of the queue, so a free holding position is reserved for it. */
  TruckHoldingAssigned: { truckId: string; holdingId: string; holdingInUse: number }
  /** Stall admission (TT-R16): no stall and no holding position is free; the head of the queue waits outside the gate (reported once per truck). */
  TruckHeldOutside: { truckId: string; queueLength: number }
  /** The truck leaves the gate lane for its holding position (TT-R16). */
  TruckRoutingToHolding: { truckId: string; holdingId: string; laneId: string; segments: MotionSegment[] }
  /** The truck stands in its holding position and waits for a stall (TT-R16). */
  TruckAtHolding: { truckId: string; holdingId: string; segments: MotionSegment[] }
  /** The truck has no stall yet (every stall is taken): it waits at the kiosk. */
  TruckWaitingForStall: { truckId: string }
  /** A truck that passed a blocked gate head has reached the head of the queue and may take a lane (TT-208). */
  TruckReachedGateHead: { truckId: string }
  /** The transferStallSelection decision gave the truck a stall; the trip over the landside roads is planned and reserved. */
  TruckStallAssigned: { truckId: string; stallId: string; blockId: string; departAt: number; waitedS: number; reservations: Reservation[] }
  /** The truck leaves the gate lane for its stall. */
  TruckRoutingToStall: { truckId: string; stallId: string; /** Its gate lane; null for a tractor of the rail terminal (#600). */ laneId: string | null; segments: MotionSegment[] }
  /**
   * The truck reached its stall's set-up point on the manoeuvring lane, past the junction (#455): it pauses to line up, then
   * reverses into the stall (`segments` = the drive here; the reverse legs come with `TruckAtStall`).
   */
  TruckReversingIntoStall: { truckId: string; stallId: string; segments: MotionSegment[] }
  /** The truck stands in its stall (backed in, cab towards the road); the landside ASC can work its chassis. */
  TruckAtStall: { truckId: string; stallId: string; segments: MotionSegment[] }
  /** The ASC interchange is finished: every leg is done. */
  TruckInterchangeDone: { truckId: string; stallId: string; serviceS: number }
  /** #600: a terminal tractor drives from a block end back to its bay beside the track; from now the stall is free. */
  TruckRoutingToTrack: { truckId: string; stallId: string; bayId: string; departAt: number; reservations: Reservation[] }
  /** #600: the tractor's trailer stands in its bay, with a box for the train or empty. */
  TruckAtTrack: { truckId: string; bayId: string; segments: MotionSegment[] }
  /** #602: a tractor sets off, without one, to the cassette `cassetteId` at `placeId` (a truck place or a stand). */
  CassetteTractorAssigned: { tractorId: string; cassetteId: string; placeId: string; departAt: number; segments: MotionSegment[]; reservations: Reservation[] }
  /** It has driven under the cassette and lifted it. */
  CassetteLifted: { tractorId: string; cassetteId: string; placeId: string }
  /** The cassette stands on its feet and the tractor is free. */
  CassetteLeft: { tractorId: string; cassetteId: string; placeId: string }
  /** The truck drives out of its stall forwards and heads for an outbound lane. */
  TruckRoutingToExit: { truckId: string; stallId: string; laneId: string; departAt: number; reservations: Reservation[] }
  /** The outbound lane has processed the truck: gate out. `turnS` = gate-in to gate-out. */
  TruckGateOut: { truckId: string; laneId: string; turnS: number; segments: MotionSegment[] }
  /** The truck has driven off the terminal. */
  TruckDeparted: { truckId: string; segments: MotionSegment[] }
  /**
   * #577: a land-side carrier took a box: off the truck at `placeId` to the landside pad `padId` (`drop`), or from the pad
   * onto the truck (`pick`). The whole trip is planned and its road reserved; it departs at `departAt`.
   */
  LandCarrierAssigned: { carrierId: string; jobId: string; kind: 'drop' | 'pick'; truckId: string | null; containerId: string; placeId: string; padId: string; departAt: number; distanceM: number; reservations: Reservation[] }
  /** The carrier stands over the box; twist-locks closing. */
  LandCarrierLocking: LandCarrierPhasePayload
  /** Box lifted: custody truck (or landside pad) → carrier. `from` = the truck place or the pad. */
  LandCarrierPicked: LandCarrierPhasePayload & { from: string }
  /** The carrier has driven clear of the truck place or landside pad `placeId`. */
  LandCarrierCleared: { carrierId: string; placeId: string; segments: MotionSegment[] }
  /** The carrier stands where the box goes and lowers it. */
  LandCarrierLowering: LandCarrierPhasePayload
  /** Box released: custody carrier → landside pad (or truck). `to` = the pad or the truck place. */
  LandCarrierDropped: LandCarrierPhasePayload & { to: string }
  /** No work: the carrier drives back to its parking spot. */
  LandCarrierReturning: { carrierId: string; departAt: number; reservations: Reservation[] }
  LandCarrierParked: { carrierId: string; nodeId: string; segments: MotionSegment[] }
  /** #564: the list of the train's booked boxes is closed: `boxes` of them stand in the yard and get a wagon place (`trainLoadPlan`). */
  TrainListClosed: { trainId: string; boxes: number }
  /** A booked box missed the train: it goes on the next one (`toTrainId`), or by truck (null). */
  TrainBoxMoved: { trainId: string; containerId: string; toTrainId: string | null }
  /** The train rolls in to its place beside the row. `segments`: metres from its place along the track (axis x). */
  TrainApproaching: { trainId: string; segments: MotionSegment[] }
  /** It stands: the wagons are checked. */
  TrainArrived: { trainId: string; lateS: number }
  /** The reach stackers may start. */
  TrainWorkStarted: { trainId: string }
  /** No more boxes are called from the yard for it; those on their way still go on. */
  TrainLoadingClosed: { trainId: string }
  /** The last lift is done: wagons, locks and brakes are checked. */
  TrainWorkDone: { trainId: string; lifts: number }
  /** Ready to leave. `lateS`: later than agreed (0 = in time). */
  TrainReady: { trainId: string; lateS: number }
  TrainLeaving: { trainId: string; segments: MotionSegment[] }
  /** Off the terminal: the track is free. */
  TrainDeparted: { trainId: string; boxes: number }
  /** #564: a reach stacker lifts a box from a wagon place to the row beside the track, or the other way. `segments`: the whole lift. */
  StackerAssigned: { stackerId: string; trainId: string; containerId: string; from: string; to: string; departAt: number; segments: MotionSegment[]; reservations: Reservation[] }
  /** Box lifted: custody wagon (or row place) to stacker. */
  StackerPicked: { stackerId: string; trainId: string; containerId: string; from: string }
  /** Box down: custody stacker to row place (or wagon). */
  StackerSetDown: { stackerId: string; trainId: string; containerId: string; to: string }
  /** The arm is back: free for the next lift. */
  StackerReady: { stackerId: string }
  /** Spreader up, gantry and trolley heading for the truck's chassis (drop). */
  AscRoutingToTruck: AscPhasePayload
  /** Over the chassis; the hoist lowers the spreader onto the box. */
  AscPositioningAtTruck: AscPhasePayload
  /** Box lifted off the chassis: custody truck → ASC. */
  AscPickedFromTruck: AscPhasePayload & { stallId: string; truckId: string }
  /** Spreader up, gantry and trolley heading for the stall (pick). */
  AscRoutingToStall: AscPhasePayload
  /** Over the stall; the hoist lowers the box onto the chassis. */
  AscPositioningAtStall: AscPhasePayload
  /** Box released on the chassis: custody ASC → truck. */
  AscDroppedAtStall: AscPhasePayload & { stallId: string; truckId: string }
  /** Spreader up, gantry and trolley heading for the box in the stack (export retrieval). */
  AscRoutingToStack: AscPhasePayload
  /** Over the stack; the hoist lowers the spreader onto the box. */
  AscPositioningAtStack: AscPhasePayload
  /** Export box locked and lifted out of its stack: custody yard slot → ASC. */
  AscRetrieved: AscPhasePayload & { yardSlotId: string; /** A rehandle (TT-12): a blocker lifted out of the way. */ rehandle?: true }
  /** Box up; gantry and trolley heading for the WTP pad. */
  AscRoutingToWtp: AscPhasePayload
  /** Over the pad; the hoist lowers the box onto it. */
  AscPositioningAtWtp: AscPhasePayload
  /** Export box released on the WTP pad: custody ASC → WTP pad. */
  AscDroppedAtWtp: AscPhasePayload & { wtpPadId: string }
  /**
   * A work package was released by the workPackageRelease decision. `ahead` =
   * released packages waiting behind the active one, after this release.
   */
  WorkPackageReleased: {
    packageId: string
    stsId: string
    vesselId: string
    kind: WorkPackageKind
    section: 'deck' | 'hold'
    bay: number
    moves: number
    ahead: number
  }
  /** The STS starts its next released package; `leadTimeS` = time since its release. */
  WorkPackageStarted: { packageId: string; stsId: string; vesselId: string; kind: WorkPackageKind; moves: number; leadTimeS: number }
  /** The package's last move is done. */
  WorkPackageCompleted: { packageId: string; stsId: string; vesselId: string; kind: WorkPackageKind; moves: number; durationS: number }
  /**
   * A released load package needs N empty containers of a size and line (TT-11). `available` = matching empties in
   * the yard that an ASC could take now; with fewer than `count` the package waits for more (asked again when an
   * empty is stacked or becomes reachable).
   */
  EmptiesRequired: { packageId: string; stsId: string; vesselId: string; size: ContainerSize; line: string; count: number; available: number }
  /** The emptyAllocation decision assigned these empties to the package; they are booked to its vessel slots. */
  EmptiesAllocated: { packageId: string; stsId: string; vesselId: string; containerIds: string[] }
  /** A transshipment box finished its yard dwell: it may now be fetched for its onward vessel (TT-11). */
  TransshipmentReady: { containerId: string; onwardVesselId: string; dwellS: number }
  /** The STS takes its next export box from its ground position and puts it in its vessel slot. */
  StsLoadStarted: { stsId: string; vesselId: string; packageId: string; containerId: string; slotId: string; segments: MotionSegment[] }
  /** The next export box is not on a ground position yet; the STS waits (counts as waiting for the SHC). */
  StsWaitingForBox: { stsId: string; containerId: string }
  /** The export box reached a ground position; the waiting STS goes on. */
  StsBoxWaitEnded: { stsId: string; containerId: string; waitedS: number }
  /** Spreader locked on the export box: custody ground position → STS. */
  StsLoadPicked: { stsId: string; containerId: string; groundPositionId: string; segments: MotionSegment[] }
  /** Box released in its vessel slot: custody STS → vessel slot. */
  StsLoaded: { stsId: string; vesselId: string; containerId: string; slotId: string; segments: MotionSegment[] }
  /** The STS finished its bays of the vessel and is free again. */
  StsWorkComplete: { stsId: string; vesselId: string }

  // ── Hatch covers (TT-R09) ────────────────────────────────────────────────────────────────────────────────
  /**
   * The crane starts a hatch move (a `hatch-remove` or `hatch-replace` package): gantry to the panel (or its laydown
   * bay), trolley out, hoist down, lock. Raised again after a rail wait or a lashing wait. `siteId` = the laydown bay
   * once claimed. `segments` = the motion that led up to the event (the crane's previous move).
   */
  StsHatchStarted: { stsId: string; vesselId: string; packageId: string; panelId: string; op: 'remove' | 'replace'; segments: MotionSegment[] }
  /** The crane idles: the panel's lashing is not released yet (`lashing`) or a replaced panel is not secured yet (`securing`). */
  StsWaitingForHatch: { stsId: string; vesselId: string; panelId: string; reason: 'lashing' | 'securing' }
  /** The lashing crew released the cleats of a panel in `delayS`, from when the deck boxes above it were gone and a team was free (#661): it is `unsecured`. */
  HatchLashingReleased: { vesselId: string; bay: number; panelId: string; delayS: number }
  /** Spreader locked on the panel and it is lifted (`from` the hatch for a removal, from the laydown for a replacement). */
  HatchLifted: { stsId: string; vesselId: string; panelId: string; from: 'hatch' | 'laydown'; weightT: number; segments: MotionSegment[] }
  /** The panel is set down in a laydown bay (`level` 0 = bottom of the stack) and the spreader unlocked. */
  HatchSetInLaydown: { stsId: string; vesselId: string; panelId: string; siteId: string; level: number; x: number; segments: MotionSegment[] }
  /** The panel is set back on `hatch` (the hatch it was placed on: always its own) and the spreader unlocked; securing starts. */
  HatchReplaced: { stsId: string; vesselId: string; panelId: string; hatch: { vesselId: string; bay: number; index: number }; segments: MotionSegment[] }
  /** The lashing crew secured a replaced panel in `delayS`, from when it was set back and a team was free (#661): deck boxes may be loaded on it. */
  HatchSecured: { vesselId: string; bay: number; panelId: string; delayS: number }
  /** All the vessel's moves are done: unmooring starts. */
  VesselWorkComplete: { vesselId: string }
  /** The vessel has left; its quay stretch is free. */
  VesselDeparted: { vesselId: string }
  DecisionRequested: DecisionRequestedPayload
  /** The handler timed out or returned an error; the fallback strategy answers next. */
  DecisionFailed: {
    correlationId: string
    decisionPoint: DecisionPointId
    failure: 'timeout' | 'error'
    message: string
    /** The fallback that will answer, e.g. "fallback:lowest-free-lane". */
    fallback: string
    /** Set for a pre-run decision (see DecisionRequested). */
    preRun?: true
  }
  DecisionResolved: DecisionResolvedPayload
  /** The warm-up is over (TT-14): KPIs and end-condition counters restart at zero. */
  WarmUpEnded: { warmUpS: number }
  ScenarioEnded: { reason: string }
  InvariantViolated: { invariant: string; message: string; offendingEventId: number; foundBy?: 'sweep' }
}

export type EventType = keyof EventPayloads

export type EventOf<K extends EventType> = EventEnvelope<K, EventPayloads[K]>

export type EngineEvent = { [K in EventType]: EventOf<K> }[EventType]
