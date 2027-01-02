/**
 * createSimulation: the single public engine API. The CLI, tests, the Web
 * Worker host and the browser dev API all drive the engine through it.
 */
import type { EngineContext, ReactorMap } from './context'
import { createDecisionRuntime, type ExternalDecisionPoint, type ExternalOutcome, type ExternalRequest } from './decisions/runtime'
import type { AsyncMode, CranePlanReply } from './decisions/types'
import { heapPop, heapPush } from './eventQueue'
import type { EngineEvent, EventOf, EventPayloads, EventSubjects, EventType } from './events'
import type { HandlerSet } from './handlers'
import { hashDigest, hashUpdate } from './hash'
import { DEFAULT_SWEEP_EVERY, InvariantTracker, STATE_NEUTRAL_EVENTS, type InvariantViolation, invariantDeadline } from './invariants'
import { buildKpiReport, type KpiReport } from './kpis'
import { kpiClockOf } from './kpi/clock'
import { createKpiCollector, type KpiSeriesReport } from './kpi/collector'
import { warmUpReactors } from './subsystems/warmUp'
import { createEventJson } from './eventJson'
import { createPrefillDriver } from './subsystems/prefill'
import { createEventLogger, type LogOptions } from './logging'
import { createQuery, type SimQuery } from './query'
import { bayTransferProblem, bayTransferReactors, boundaryTransfers, transferredCranes } from './cranePlan/transfer'
import type { BayTransfer, BayTransferProblem, PlanCrane } from './cranePlan/types'
import { estimateCranes, planAccuracy, readCranePlan, type CranePlanView, type PlanAccuracy } from './cranePlan/plan'
import { drawFrom } from './rng'
import { createInitialState, resolveSubsystemModes, type CustodyRef, type SimState, type TruckDraw, type TrucksFollowed } from './state'
import { ascReactors } from './subsystems/asc'
import { berthReactors, cranePlanProblem } from './subsystems/berth'
import { ascOutageProblem, type AscOutageProblem } from './subsystems/ascOutage'
import { ascOutageView, type AscOutageView } from './subsystems/ascDispatch'
import { quayReactors } from './subsystems/quay'
import { boomReactors } from './subsystems/boom'
import { loadPrepReactors } from './subsystems/loadPrep'
import { workPackageReactors } from './subsystems/workPackages'
import { hatchReactors } from './subsystems/hatch'
import { emptiesReactors } from './subsystems/empties'
import { transshipmentReactors } from './subsystems/transshipment'
import { shcReactors } from './subsystems/shc'
import { predictedReady, type PredictedReady } from './predictions'
import { cassetteReactors } from './subsystems/cassettes'
import { landsideReactors } from './subsystems/landside'
import { landCarrierReactors } from './subsystems/landCarriers'
import { trainReactors } from './subsystems/trains'
import type { ScenarioConfig, SubsystemModes } from '../scenario/types'
import { assertValidScenario } from '../scenario/validate'

// 0.64.0 (#429): load boxes draw their stored properties before booking (a transshipment box in a shared cell is now
// TRANSSHIPMENT, not EXPORT), and the planner and late exports book through one function (scenario/loadBooking.ts).
// 0.65.0 (#430): load stowage `grouped` (vesselPlanning.loadStowage, the default) books load boxes by profile: one
// size per bay section where the mix allows, POD bands with later ports lower, 20s paired by POD, empties on top.
// Bookings, event-log hashes and goldens change; `round-robin` keeps the 0.64.0 bookings.
// 0.66.0 (#432): under `grouped` a late export (a truck-delivered box booked after the run starts) goes on top of a
// band of its own profile when one has room, else bottom-up as before; `round-robin` is unchanged.
// 0.67.0 (#431): under `grouped` a load package is also cut where the profile changes (one band, one package; a bay
// section can hold several, lower band first). Package ids, event-log hashes and goldens change; `round-robin` cuts as before.
// 0.68.0 (#433): under `grouped` each bay's share of the laden load boxes counts boxes (moves, as the crane plan
// counts them), not booking units, so twin pairs no longer pile extra load moves into the first bays and their crane.
// Bookings, event-log hashes and goldens change; `round-robin` is unchanged.
/** Bump when engine behaviour changes in a way that invalidates snapshots. */
// 0.69.0 (#425 review): under `grouped` a band of one profile is one load package: each band's slots are one run of
// the load sequence, lower band first (packages were cut on every profile change, so a band interleaved with another
// in a tier made several). Twin 20s pair only within one POD and a lone 20 completes a half of its own POD first
// (another POD's only as a last resort); a lone 20 completing a half now counts in its bay's share. Bookings, package
// ids, event-log hashes and goldens change; `round-robin` is unchanged.
// 0.70.0 (#437): under `grouped` each bay's laden load share is set against its discharge moves.
// 0.71.0 (#439): arrival discharge lies level over the full width of each bay section (it used the fewest centre
// stacks, filled to full height) and bay discharge weights narrow from 0.1 to 2.0 to 0.6 to 1.4. A lone 20 on an open
// lone aft half no longer leaves that aft half completable (its fore half would have floated). Bay plans, event-log
// hashes and goldens change, under both load stowages.
// 0.73.0 (#448): load stowage `tier-first` is the default: each bay gets a slice of every profile (the `grouped`
// shares) and fills its hold lowest tier first across every row (centreline first), then the deck, twin 20s below 40s,
// later PODs and heavier boxes lower; a late export goes on a stack topped by its profile, else the lowest free cell of
// the bay with the fewest bookings. Bookings, event-log hashes and goldens change; `grouped` and `round-robin` are unchanged.
// 0.74.0 (#454): an X/Z motion segment may carry `reverse: true` (driven in reverse); trucks backing out of a transfer
// stall or a holding position and SHCs clearing a WTP pad carry it. The mark is not hashed: event-log hashes and
// goldens are unchanged.
// 0.75.0 (#455): trucks reverse into a transfer stall (LSTP) and drive out forwards: a set-up node per stall on the
// inbound road (`landside.stallReverse`), event `TruckReversingIntoStall`, invariant `landside.stall-reverse-in`; a
// pick's rehandle-room check also counts the drops of trucks holding a stall of the block. Event-log hashes and the
// landside goldens change.
// 0.76.0: transfer stalls 4.5 m apart instead of 5.5 m (`STALL_PITCH_M`), so the ASC legs clear the trucks in the outer
// stalls. Truck routes and ASC trolley moves to the stalls change length: event-log hashes and the landside goldens change.
// 0.77.0: the terminal road is 4.5 m further from the stalls (`ROAD_GAP_M`), so parked cabs stay off it. Truck routes
// change length: event-log hashes and the landside goldens change.
// 0.78.0: a twin lift is set down end to end in one ground lane, both boxes at once (two `StsGrounded` at one time, on
// `<sts>-GP<n>f` and `<sts>-GP<n>a`), after one ground-position decision; it was one lane per box. The aft box of a pair
// is offered to SHCs once one is on its way for the fore box; an SHC with `twinCarry` can take both
// (`twinPositions.ts`). Invariant `position.no-overlap`. Event-log hashes and goldens with twin lifts change.
// 0.79.0: the first holding spur stands 18.5 m west of the westmost block's centre line (`HOLDING_BLOCK_GAP_M`) instead of
// 8 m west of the first stall, so holding bays clear the ASC rail and its fence. Only scenarios with holding positions change.
// 0.80.0: a truck reversing into its stall gives the inbound road back once its cab is past the road edge, not when it has
// stopped, 1.5 m further in. Truck start times change: event-log hashes and the landside goldens change.
// 0.82.0: a one-way manoeuvring lane in front of each block (`LandsideGraph.lanes`), off the inbound road, which lies 10 m
// further from the stalls: trucks reverse into their stall from the lane and no longer hold the road. Every landside ends
// in the wide turnaround (`landside.teardropLoop` is gone), and trucks take every corner rolling. A truck leaving a
// holding position backs out along the road before it drives off. Event-log hashes and the landside goldens change.
// 0.83.0 (#525): booked trucks do the job they booked. In the presets trucks bring exports for ships calling after the simulated
// day (`landside.exportsForLaterCalls`) and 75 % of the starting imports are ready at t = 0 (`yardStart.importsReadyPct`); a
// booking whose job cannot be done at its time is swapped while booking (`Appointment.askedFor`, KPI `appointments.swapped`);
// a grouped pre-fill spreads the imports over the blocks. Event-log hashes and the goldens with these change.
// 0.84.0 (#423): crane plan times from a measured pace. A scenario with `quay.planPace` (the TTI presets) sends it to the
// `cranePlan` decision in `estimator.pace`, predicts each package lift by lift with the usual waits, and walks the rail so
// cranes queue for each other. Only predictions change: with the default plan every crane does the same work at the same
// time. Event-log hashes of the TTI presets change (the request is logged); goldens do not. `hatch-clear` may choose otherwise.
// 0.85.0: shuttle carriers keep clear of each other and of standing boxes (`apron.keepClear`, `engine/shcClearance.ts`), and the
// presets put the STS lanes behind the landside rail as at the real TTI, hatch covers between the legs and the yard 22 m further
// back. Event-log hashes of the presets change; scenarios with the default layout do the same work at the same time.
// 0.86.0: cranes of the presets hoist and trolley together over the quay (`kinematics.sts.overlap`, `engine/stsOverlap.ts`), and hold
// the lane until the empty spreader is over a shuttle carrier (`apron.keepClear`). Event-log hashes of the presets change;
// scenarios without the settings do not.
// 0.87.0: with `apron.keepClear`, cranes and shuttle carriers set a box down only after every drive already planned across, into or
// out of its lane there, and crossings keep 12 m from boxes (`engine/craneClearance.ts`). Event-log hashes of the presets change.
// 0.88.0 (#560): a second row of WTP pads behind the first (`apron.padRows`), on in the presets as at the real TTI: SHCs drive over the
// front pads to the rear ones, and the stacks and everything landside of them lie 18 m further back. Event-log hashes of the presets
// change; scenarios with one row do not.
// 0.89.0 (#568): the 400 m and 366 m ships have their bridge forward and their funnel aft, each between the bays (`VesselClassSpec.
// bayGaps`, `superstructures`), so most of their bays lie elsewhere along the quay. Cranes raise for each one apart, also when they step
// aside or move hatch covers, never lower onto one, and the crane plan counts the time (`EstimatorParams.boom`). Event-log
// hashes and goldens of runs with these ships change; others do not.
// 0.90.0 (#563): the TTI presets place their blocks 31 m apart from 150 m along the quay (`yard.placement`), and SHCs wait at most 60 m
// from their crane or block (`apron.queueReachM`). A truck keeps to its own block's manoeuvring lane into and out of a stall. The TTI
// quay cranes work around their neighbours (`quay.workAroundNeighbours`)
// and ships wait for cranes about to come free (`quay.waitForCranes`). Event-log hashes of the TTI presets change; goldens and
// "Small automated" do not.
// 0.91.0 (#577): `landside.handover`: trucks are served in a handover area beside the gate, and land-side shuttle carriers (events
// `LandCarrier*`, decision point `landCarrierDispatch`) run the boxes to and from ground pads at the landside end of the blocks. On in
// the TTI presets, whose peak day takes at most 90 bookings an hour; event-log hashes of the TTI presets change, goldens do not.
// 0.92.0 (#564): container trains (`config.rail`): events `Train*` and `Stacker*`, decision point `trainLoadPlan`, invariant
// `rail.wagon-load`; `landCarrierDispatch` reads trains too. On in the TTI presets, whose blocks also start on a truck's box when the
// truck arrives (`handover.fetchAhead`); the peak day takes 104 bookings an hour and finds a free window for a truck whose window is
// full (`appointments.moveWithinS`). Event-log hashes of the TTI presets change; goldens and the other presets do not.
// 0.93.0 (#565): reefer racks (`BlockConfig.reeferRacks`): reefers stand on both sides of them at the truck end of a block, and nothing
// else does. On in the TTI presets, in place of powered rows; their event-log hashes change, goldens and the other presets do not.
// 0.94.0 (#564): a train books boxes that are still on a ship only when that ship finds a berth on arrival or comes 40 h before the list
// closes. The TTI presets' first train comes with the first ship (08:30). Event-log hashes of scenarios with trains change.
// 0.95.0 (#609): a way out at the far end (`gate.outAt`) in a yard made bigger in the settings: the exit road goes on past the out lanes, or is
// left out where the gate reaches it. Event logs change only for such yards; presets and goldens do not.
// 0.96.0 (#600): trains where trucks are served at the block ends (`rail.carriers`: tractors). TTI 2028 has trains now, so its event logs change;
// scenarios without tractors keep theirs, and so do the goldens.
// 0.97.0 (#614, #615): trucks keep their distance in the queue before the gate and on the way into it (`engine/gateQueue.ts`), with slots 21 m
// apart (19 before) that leave the turn off the access road free, and the head 3 m further from the lanes; TTI's trucks keep right on the
// access road. A truck that brings a box and collects one may drop it in the yard reserve when its block has no other place. Event-log
// hashes and goldens of every scenario with trucks change; others do not.
// 0.98.0 (#602): rail gantries (`rail.gantries`) and tractors that move cassettes (`rail.carriers`: cassettes, events `Cassette*`,
// invariants `rail.gantry-order` and `rail.cassette-towed`). London Gateway has trains now, so its event logs change; no others do.
// 0.99.0 (#626): a rail gantry has the links of the tractors' road to itself while its legs pass or stand in them, and waits between lifts where no
// tractor drives (invariant `rail.gantry-clear-of-tractors`). Event logs of scenarios with rail gantries change: London Gateway and `train-with-cassettes`.
// 0.100.0 (#622): past the gate a truck starts its trip when the whole of it keeps clear of every other trip, as trucks are drawn
// (`engine/truckClearance.ts`). Event-log hashes and goldens of scenarios in which two trucks would have touched change; others do not.
// 0.101.0 (#666): a fallback reply that names a job or pad another SHC has just taken is asked again, as a built-in strategy's reply
// always was. Runs in which two SHCs fell back to the same job stopped on `claim.single-holder`; they go on now. Others do not change.
export const ENGINE_VERSION = '0.101.0'
export const SNAPSHOT_SCHEMA_VERSION = 1

/** Subsystem reactors, in call order (the decision runtime's bookkeeping reactors run first). */
const REACTORS: ReactorMap[] = [berthReactors, workPackageReactors, bayTransferReactors, hatchReactors, quayReactors, boomReactors, loadPrepReactors, shcReactors, ascReactors, emptiesReactors, transshipmentReactors, trainReactors, landsideReactors, cassetteReactors, landCarrierReactors, warmUpReactors]

export interface SimulationOptions {
  /** Overrides `config.seed`. */
  seed?: number
  /** Overrides `config.decisions.asyncMode` (default 'keep-running'). */
  asyncMode?: AsyncMode
  /**
   * Decision points the host answers itself (#666): no handler is called, and a request waits until `settleExternalDecision`.
   * Meant for async mode `pause`, where `runUntil` stops with `waiting-for-decision` once nothing else can happen at this time.
   */
  externalDecisions?: readonly ExternalDecisionPoint[]
  invariants?: {
    /** Check all invariants after every event (default true). */
    enabled?: boolean
    /** Stop the run at the first violation (default true). */
    failFast?: boolean
    /**
     * Run a full sweep of every invariant every Nth event (default 1000). Between sweeps each event is checked
     * incrementally (only the invariants and entities it touched); the event that ends the run is always swept.
     * `1` sweeps after every event.
     */
    sweepEvery?: number
    /**
     * Check each event incrementally between sweeps (default true). `false` is sweep-only: no per-event check, a full
     * sweep every `sweepEvery` events and at the end of the run (the browser worker's default, much cheaper). The event
     * log is the same either way unless a violation occurs; a violation a sweep finds is reported with `foundBy: 'sweep'`.
     */
    perEvent?: boolean
  }
  /**
   * Subsystem modes (override `config.subsystems`): real, instant (same
   * events, no durations) or off. SHC defaults to real when SHCs and blocks
   * exist; ASC defaults to real when blocks exist.
   */
  subsystems?: SubsystemModes
  /**
   * Skip the pre-run phase of a pre-filled start (V11-13): the caller is about to `restore` a snapshot, which
   * brings its own state, so no handler is asked. Used by `restoreSimulation`.
   */
  skipPreRun?: boolean
  /** Structured logging: each committed event that passes the verbosity filter is written as a `LogRecord`. */
  log?: LogOptions
}

export type SimStatus = 'ready' | 'ended' | 'failed'

export interface RunCondition {
  /** Stop once all events at or before this sim time are processed; `now` becomes `time`. */
  time?: number
  /** Stop right after an event of this type. */
  eventType?: EventType
  vesselsCompleted?: number
  moves?: number
  /** Stop after this many events in this call. */
  maxEvents?: number
  /** Stop right after an event for which this returns true. */
  predicate?: (event: EngineEvent) => boolean
}

/**
 * `waiting-for-decision`: the engine cannot proceed until an async handler
 * replies (pause mode with a pending decision, or nothing else queued).
 * `runUntilAsync` awaits the reply and continues.
 */
export type StopReason = 'condition' | 'ended' | 'failed' | 'idle' | 'max-events' | 'waiting-for-decision'

export interface RunResult {
  reason: StopReason
  eventsProcessed: number
  now: number
}

export interface SimError {
  /** Event being processed when the error occurred (null if none). */
  eventId: number | null
  t: number
  message: string
}

export interface InvariantReport {
  enabled: boolean
  /** Number of events after which invariants were checked (incrementally or by a full sweep). */
  checks: number
  violations: InvariantViolation[]
}

/** Why a snapshot cannot be restored by this engine. */
export type SnapshotCompat =
  | { ok: true }
  | {
      ok: false
      reason: 'not-a-snapshot' | 'engine-version' | 'schema-version'
      savedEngineVersion?: string
      currentEngineVersion: string
    }

/** Whether `snapshot` can be restored by this engine (does not throw; `restore` throws a `SnapshotCompatError` for the same cases). */
export function checkSnapshotCompat(snapshot: SimSnapshot): SnapshotCompat {
  if (snapshot?.kind !== 'terminal-twin-snapshot') return { ok: false, reason: 'not-a-snapshot', currentEngineVersion: ENGINE_VERSION }
  if (snapshot.engineVersion !== ENGINE_VERSION)
    return { ok: false, reason: 'engine-version', savedEngineVersion: snapshot.engineVersion, currentEngineVersion: ENGINE_VERSION }
  if (snapshot.schemaVersion !== SNAPSHOT_SCHEMA_VERSION)
    return { ok: false, reason: 'schema-version', savedEngineVersion: snapshot.engineVersion, currentEngineVersion: ENGINE_VERSION }
  return { ok: true }
}

export class SnapshotCompatError extends Error {
  readonly reason: 'not-a-snapshot' | 'engine-version' | 'schema-version'
  readonly savedEngineVersion?: string
  readonly currentEngineVersion: string
  constructor(c: Extract<SnapshotCompat, { ok: false }>) {
    super(
      c.reason === 'not-a-snapshot'
        ? 'Not a Terminal Twin snapshot'
        : c.reason === 'engine-version'
          ? `Snapshot engine version ${c.savedEngineVersion} != ${c.currentEngineVersion}`
          : `Snapshot schema version differs from this engine's (${SNAPSHOT_SCHEMA_VERSION})`,
    )
    this.name = 'SnapshotCompatError'
    this.reason = c.reason
    this.savedEngineVersion = c.savedEngineVersion
    this.currentEngineVersion = c.currentEngineVersion
  }
}

export interface SimSnapshot {
  kind: 'terminal-twin-snapshot'
  schemaVersion: typeof SNAPSHOT_SCHEMA_VERSION
  engineVersion: string
  config: ScenarioConfig
  seed: number
  status: SimStatus
  firstError: SimError | null
  invariants: InvariantReport
  state: SimState
  log: EngineEvent[]
}

export type EventListener = (event: EngineEvent) => void

export interface Simulation {
  readonly config: ScenarioConfig
  readonly seed: number
  readonly status: SimStatus
  /** Current sim time (s from scenario start). */
  readonly now: number
  /** First reactor error or invariant violation, if any. */
  readonly firstError: SimError | null
  readonly query: SimQuery
  /** Process the next event. Returns it, or null if nothing was processed. */
  step(): EngineEvent | null
  /** Run until the condition, the scenario end, a failure or an empty queue. No condition = to the end. */
  runUntil(condition?: RunCondition): RunResult
  /** Like runUntil, but awaits async (Promise) handlers instead of stopping with 'waiting-for-decision' (it still stops for `externalDecisions`). */
  runUntilAsync(condition?: RunCondition): Promise<RunResult>
  readonly asyncMode: AsyncMode
  /** Requests that wait for the host (`externalDecisions`), in the order of their `DecisionRequested` events. */
  pendingExternalDecisions(): (ExternalRequest & { requestSeq: number })[]
  /** Answer one of them: its outcome events are due at the current sim time. `wallMs`: how long the answer took. */
  settleExternalDecision(correlationId: string, outcome: ExternalOutcome, wallMs?: number): void
  snapshot(): SimSnapshot
  /** Replace this simulation's state with a snapshot's (handlers, options and subscribers are kept). */
  /** `adopt: true` takes the snapshot object itself instead of a copy (the caller must not use it again; a large snapshot needs this to fit in memory). */
  restore(snapshot: SimSnapshot, options?: { adopt?: boolean }): void
  /** The event and its cause chain back to the root: [event, parent, …, root]. */
  why(eventId: number): EngineEvent[]
  subscribe(listener: EventListener, filter?: { types?: EventType[] }): () => void
  /** Schedule an external event (dev API / tests) as an extra root (`causedBy` null) at sim time `at` (>= now). */
  inject<K extends EventType>(type: K, at: number, subjects: EventSubjects, payload: EventPayloads[K]): EventOf<K>
  eventLog(): readonly EngineEvent[]
  eventLogHash(): string
  kpiReport(): KpiReport
  /** Every KPI as hourly, per-shift and whole-run series (the collector behind the KPI strip, report and exports). */
  kpiSeries(): KpiSeriesReport
  invariantReport(): InvariantReport
  /** A vessel's crane plan with times recalculated from where each crane is now (#288), or null before its split. */
  cranePlan(vesselId: string): CranePlanView | null
  /** The same read for other crane lists (#663): of a plan that is asked for now, or after a change to the one there is. */
  estimateCranes(vesselId: string, cranes: PlanCrane[]): CranePlanView
  /** The crane plan reply that is the next event, or null (#663). */
  nextCranePlanReply(): EventOf<'DecisionResolved'> | null
  /** Why that reply could not be `reply`, or null. */
  cranePlanProblem(reply: CranePlanReply): string | null
  /** Put `reply` in its place: what-if runs only. The log names the handler `substitute`. */
  substituteCranePlan(reply: CranePlanReply): void
  /** What-if runs (#663): write down every truck that comes from now on, and the list so far. The event log stays as it is. */
  recordTrucks(): void
  truckRecord(): readonly TruckDraw[]
  /** What-if runs: from now on the trucks of another run come, recorded from this same moment. */
  followTrucks(draws: readonly TruckDraw[]): void
  trucksFollowed(): TrucksFollowed
  /** The bays at a boundary between two cranes, with the reason a bay cannot change cranes now (#663). */
  bayTransfers(vesselId: string): { transfer: BayTransfer; problem: BayTransferProblem | null; cranes: PlanCrane[] }[]
  /** Why a yard crane cannot be taken out of service for `durationS` (#664), or null. */
  ascOutageProblem(ascId: string, durationS: number): AscOutageProblem | null
  /** The stop of a yard crane asked for in this run, with what its partner can and cannot reach now; null without one. */
  ascOutage(): AscOutageView | null
  /** Plan accuracy per vessel with a plan (#288). */
  planAccuracy(): PlanAccuracy[]
  /** Predicted ready times of upcoming boxes (STS ground positions, WTP pads), soonest first (TT-R13). */
  predictedReady(): PredictedReady[]
  /** Cost of invariant checking so far (not part of the report or snapshots: wall time is not deterministic). */
  invariantStats(): InvariantStats
}

export interface InvariantStats {
  /** Events checked incrementally, and full sweeps run (the first check after a restore is a sweep). */
  incremental: number
  sweeps: number
  /** Wall time spent in invariant checks, ms. */
  wallMs: number
}

/**
 * The event as the measured clock sees it (warm-up removed): its time and every absolute time in its payload (a
 * departure time `departAt`, planned motion segments) move back, so a warm-up event lands at a negative time.
 */
function shiftEvent(ev: EngineEvent, by: number): EngineEvent {
  const payload = ev.payload as unknown as { segments?: { t0: number; t1: number }[]; departAt?: number }
  let shifted = payload
  if (Array.isArray(payload.segments)) shifted = { ...shifted, segments: payload.segments.map((s) => ({ ...s, t0: s.t0 - by, t1: s.t1 - by })) }
  if (typeof payload.departAt === 'number') shifted = { ...shifted, departAt: payload.departAt - by }
  return { ...ev, t: ev.t - by, payload: shifted } as unknown as EngineEvent
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export function createSimulation(
  config: ScenarioConfig,
  handlers: Partial<HandlerSet> = {},
  options: SimulationOptions = {},
): Simulation {
  assertValidScenario(config, options.subsystems)
  const seed = options.seed ?? config.seed
  const invariantsEnabled = options.invariants?.enabled ?? true
  const failFast = options.invariants?.failFast ?? true
  const perEvent = options.invariants?.perEvent ?? true
  const sweepEvery = Math.max(1, Math.floor(options.invariants?.sweepEvery ?? DEFAULT_SWEEP_EVERY))
  const tracker = new InvariantTracker()
  let invariantWallMs = 0
  let sinceSweep = 0

  let state = createInitialState(config, seed, resolveSubsystemModes(config, options.subsystems))
  let log: EngineEvent[] = []
  let byId = new Map<number, EngineEvent>()
  let status: SimStatus = 'ready'
  let firstError: SimError | null = null
  let invariants: InvariantReport = { enabled: invariantsEnabled, checks: 0, violations: [] }
  const listeners = new Set<{ fn: EventListener; types?: Set<EventType> }>()
  const query = createQuery(() => state, config)
  const decisions = createDecisionRuntime({
    getState: () => state,
    config: config.decisions,
    handlers,
    asyncMode: options.asyncMode ?? config.decisions?.asyncMode ?? 'keep-running',
    external: options.externalDecisions,
    query,
    scheduleFrom: (causedBy, type, at, subjects, payload) => schedule(makeEvent(type, at, causedBy, subjects, payload) as EngineEvent),
  })
  const prefill = createPrefillDriver(() => state, config, seed)
  const reactorMaps: ReactorMap[] = [decisions.reactors, ...REACTORS, prefill.reactors]
  const vesselBoxes = Object.fromEntries(Object.values(state.vessels).map((v) => [v.id, v.remainingDischarge + v.remainingLoad]))
  const startCells: Record<string, number> = {}
  for (const s of Object.values(state.yardSlots)) startCells[s.blockId] = (startCells[s.blockId] ?? 0) + s.span
  // a pre-filled start places its boxes in the pre-run phase: its stacks are counted once the last one is placed
  const initialCells = (): Record<string, number> => state.prefillCells ?? startCells
  // a warm-up start (TT-14): the KPI series start when the measured period does, on a clock moved by the warm-up
  /** Sim time on the measured clock (0 during the warm-up). */
  const measuredNow = (): number => Math.max(0, state.now - (state.warmUp?.durationS ?? 0))
  // A measurement warm-up (#309 review): the collector runs on the measured clock from the start and sees the
  // warm-up as negative times, so work in progress at the warm-up end is cut there (intervals start at 0) and
  // counts before it are dropped; nothing is rebuilt at `WarmUpEnded`.
  const newCollector = () => {
    const w = state.warmUp
    const info = { vesselBoxes, containerSize: (id: string) => state.containers[id].size, initialCells: initialCells() }
    if (!w) return createKpiCollector(config, info)
    const clock = kpiClockOf(config)
    return createKpiCollector({ ...config, kpi: { ...config.kpi, startTimeOfDayS: clock.startTimeOfDayS + w.durationS } }, info)
  }
  /** Feed the collector: with a warm-up, every event is shifted to the measured clock. */
  const feed = (ev: EngineEvent): void => {
    // the pre-run phase is not part of the measured run: its decisions are in the log but not in the KPI series.
    // The collector starts from the stacks the pre-run built, so it is renewed once the last box is placed.
    if ((ev.payload as { preRun?: boolean }).preRun) {
      if (state.prefillCells && !collectorSeeded) {
        collectorSeeded = true
        collector = newCollector()
      }
      return
    }
    const w = state.warmUp
    collector.ingest(w ? shiftEvent(ev, w.durationS) : ev)
  }
  let collectorSeeded = false
  let collector = newCollector()
  if (options.log) listeners.add({ fn: createEventLogger(options.log) })

  function makeEvent<K extends EventType>(
    type: K,
    t: number,
    causedBy: number | null,
    subjects: EventSubjects,
    payload: EventPayloads[K],
  ): EventOf<K> {
    return { id: state.nextEventId++, seq: -1, t, type, causedBy, subjects, payload }
  }

  function schedule(ev: EngineEvent): void {
    if (ev.t < state.now) throw new Error(`Cannot schedule ${ev.type} at ${ev.t} before now (${state.now})`)
    heapPush(state.queue, ev)
  }

  const hashedJsonPieces = createEventJson()

  /** Append a processed event to the log, hash it and notify subscribers. */
  function commit(ev: EngineEvent): void {
    ev.seq = state.nextSeq++
    log.push(ev)
    byId.set(ev.id, ev)
    feed(ev)
    for (const piece of hashedJsonPieces(ev)) state.logHash = hashUpdate(state.logHash, piece)
    for (const l of listeners) if (!l.types || l.types.has(ev.type)) l.fn(ev)
  }

  function fail(error: SimError): void {
    status = 'failed'
    firstError ??= error
  }

  function endScenario(reason: string, t: number, causedBy: number | null): void {
    state.now = t
    state.ended = { reason, t }
    commit(makeEvent('ScenarioEnded', t, causedBy, {}, { reason }))
    status = 'ended'
  }

  /** Sim time at which `simDurationS` is reached: it counts the measured period, so a warm-up comes first. */
  function durationEnd(): number | undefined {
    const d = config.endConditions.simDurationS
    return d === undefined ? undefined : d + (state.warmUp?.durationS ?? 0)
  }

  function endConditionMet(): string | null {
    const ec = config.endConditions
    // no end condition configured: end when every scheduled vessel has departed
    if (state.warmUp && !state.warmUp.ended) return null // warm-up counts toward nothing
    if (ec.vesselsCompleted === undefined && ec.moves === undefined && ec.simDurationS === undefined) {
      const n = config.vessels.length - (state.warmUp?.vesselsCompletedBefore ?? 0)
      return n > 0 && state.kpis.vesselsCompleted >= n ? `vesselsCompleted >= ${n}` : null
    }
    if (ec.vesselsCompleted !== undefined && state.kpis.vesselsCompleted >= ec.vesselsCompleted)
      return `vesselsCompleted >= ${ec.vesselsCompleted}`
    if (ec.moves !== undefined && state.kpis.movesCompleted >= ec.moves) return `moves >= ${ec.moves}`
    return null
  }

  function makeContext(current: EngineEvent): EngineContext {
    const ctx: EngineContext = {
      state,
      config,
      query,
      current,
      schedule: (type, at, subjects, payload) => {
        const ev = makeEvent(type, at, current.id, subjects, payload)
        schedule(ev as EngineEvent)
        return ev
      },
      requestDecision: (dp, request, subjects, opts) => decisions.request(ctx, dp, request, subjects, opts),
      random: (stream) => drawFrom(state.rng, stream),
      transferCustody: (containerId: string, to: CustodyRef) => {
        const box = state.containers[containerId]
        if (!box) throw new Error(`transferCustody: unknown container ${containerId}`)
        box.custody = { ...to }
        box.custodyHistory.push({ t: state.now, owner: { ...to }, eventId: current.id })
      },
    }
    return ctx
  }

  function react(ev: EngineEvent): void {
    const ctx = makeContext(ev)
    for (const reactors of reactorMaps) {
      const reactor = reactors[ev.type] as ((e: EngineEvent, c: EngineContext) => void) | undefined
      reactor?.(ev, ctx)
    }
  }

  /**
   * Check the invariants after `ev`: incrementally, or by a full sweep when one is due or `forceSweep` is set.
   * Violations are logged; returns true when a fail-fast violation stopped the run.
   */
  function checkInvariants(ev: EngineEvent, forceSweep: boolean, counted = true): boolean {
    const started = performance.now()
    const sweep = ++sinceSweep >= sweepEvery || forceSweep
    if (sweep) sinceSweep = 0
    if (counted) invariants.checks++ // `checks` is in the golden summaries: the closing sweep of a duration-ended run is not an event check
    const violations = sweep ? tracker.sweep(state, config) : tracker.check(state, config, ev)
    invariantWallMs += performance.now() - started
    for (const v of violations) {
      // a sweep-only run finds every violation by a sweep, so say so: the event it names is the last one before the sweep, not the culprit
      const sweepOnly = sweep && !perEvent
      invariants.violations.push({ ...v, eventId: ev.id, t: ev.t, ...(sweepOnly ? { foundBy: 'sweep' as const } : {}) })
      commit(
        makeEvent('InvariantViolated', ev.t, ev.id, {}, {
          invariant: v.invariant,
          message: v.message,
          offendingEventId: ev.id,
          ...(sweepOnly ? { foundBy: 'sweep' as const } : {}),
        }),
      )
      if (failFast) fail({ eventId: ev.id, t: ev.t, message: `[${v.invariant}] ${v.message}${sweepOnly ? ' (found by a sweep; the event named is the last before it, not necessarily the culprit)' : ''}` })
    }
    return violations.length > 0 && failFast
  }

  function step(): EngineEvent | null {
    if (status !== 'ready') return null
    decisions.drain()
    if (decisions.waiting()) return null
    const next = state.queue[0]
    const duration = durationEnd()
    // TT-183: a time-based invariant (a truck's stall or exit-slot wait, an idle yard deadlock) that reaches its limit before
    // the next event, or before the run ends, is checked at that time: no event may fall inside the wait to report it
    const horizon = Math.min(next ? next.t : Infinity, duration ?? Infinity)
    const deadline = invariantsEnabled && log.length > 0 ? invariantDeadline(state, config, horizon, !next) : null
    if (deadline !== null) {
      state.now = deadline
      if (checkInvariants(log[log.length - 1], true, false)) return log[log.length - 1]
    }
    if (duration !== undefined && (!next || next.t > duration)) {
      // the run's last event is always swept, even when the run ends on its duration instead of on an event. The clock
      // moves to the end first, so a time-based invariant sees the time that passed after the last event (TT-175: a truck
      // silent at its stall until the end, `landside.stranded-truck`)
      if (invariantsEnabled && log.length > 0 && (sinceSweep > 0 || state.now < duration)) {
        state.now = Math.max(state.now, duration)
        if (checkInvariants(log[log.length - 1], true, false)) return log[log.length - 1]
      }
      endScenario(`simDurationS >= ${config.endConditions.simDurationS}`, Math.max(state.now, duration), null)
      return log[log.length - 1]
    }
    const ev = heapPop(state.queue)
    if (!ev) return null
    state.now = ev.t
    try {
      react(ev)
    } catch (err) {
      commit(ev)
      fail({ eventId: ev.id, t: ev.t, message: err instanceof Error ? err.message : String(err) })
      return ev
    }
    commit(ev)
    const endReason = endConditionMet()
    // the pre-run phase builds the yard box by box: nothing runs yet, so its events are not checked one by one;
    // the last pre-run event is swept (the whole starting state)
    const midPreRun = state.prefill !== undefined
    const endsPreRun = !midPreRun && (ev.payload as { preRun?: boolean }).preRun === true
    const forceSweep = Boolean(endReason) || endsPreRun
    const skipCheck = STATE_NEUTRAL_EVENTS.has(ev.type) && !forceSweep // #226: changes nothing an invariant reads
    // sweep-only: an event is checked only when it ends the run or the pre-run, or a sweep is due
    const sweepDue = perEvent || forceSweep || sinceSweep + 1 >= sweepEvery
    if (!perEvent && !midPreRun && !skipCheck) sinceSweep = sweepDue ? sinceSweep : sinceSweep + 1
    if (invariantsEnabled && !midPreRun && !skipCheck && sweepDue && checkInvariants(ev, forceSweep)) return ev
    if (endReason) endScenario(endReason, ev.t, ev.id)
    return ev
  }

  function runUntil(cond: RunCondition = {}): RunResult {
    let processed = 0
    const done = (reason: StopReason): RunResult => ({ reason, eventsProcessed: processed, now: state.now })
    for (;;) {
      if (status === 'ended') return done('ended')
      if (status === 'failed') return done('failed')
      if (cond.maxEvents !== undefined && processed >= cond.maxEvents) return done('max-events')
      decisions.drain()
      // keep-running + a time condition: the clock may advance past an in-flight async reply
      if (decisions.waiting() && (decisions.asyncMode === 'pause' || cond.time === undefined))
        return done('waiting-for-decision')
      const next = state.queue[0]
      if (cond.time !== undefined && (!next || next.t > cond.time)) {
        const duration = durationEnd()
        if (duration === undefined || cond.time < duration) {
          state.now = Math.max(state.now, cond.time)
          return done('condition')
        }
      }
      const ev = step()
      if (!ev) return done('idle')
      processed++
      if (cond.eventType !== undefined && ev.type === cond.eventType) return done('condition')
      if (cond.predicate?.(ev)) return done('condition')
      if (cond.vesselsCompleted !== undefined && state.kpis.vesselsCompleted >= cond.vesselsCompleted)
        return done('condition')
      if (cond.moves !== undefined && state.kpis.movesCompleted >= cond.moves) return done('condition')
    }
  }

  async function runUntilAsync(cond: RunCondition = {}): Promise<RunResult> {
    let processed = 0
    for (;;) {
      const left = cond.maxEvents === undefined ? undefined : cond.maxEvents - processed
      const result = runUntil({ ...cond, maxEvents: left })
      processed += result.eventsProcessed
      if (result.reason !== 'waiting-for-decision' || decisions.needsHost()) return { ...result, eventsProcessed: processed }
      await decisions.nextSettled()
    }
  }

  function nextCranePlanReply(): EventOf<'DecisionResolved'> | null {
    const ev = state.queue[0]
    return ev?.type === 'DecisionResolved' && ev.payload.decisionPoint === 'cranePlan' ? ev : null
  }

  // Root event: everything else descends from it. A pre-filled start runs its pre-run phase first (the last
  // pre-run decision schedules ScenarioStarted); a synchronous handler completes it right here, an async one
  // leaves it in flight (the run then reports `waiting-for-decision`).
  if (!state.prefill) schedule(makeEvent('ScenarioStarted', 0, null, {}, { scenario: config.name, seed }))
  else if (!options.skipPreRun) {
    const rootEvent = { id: -1, seq: -1, t: 0, type: 'ScenarioStarted', causedBy: null, subjects: {}, payload: { scenario: config.name, seed } } as EngineEvent
    const root: EngineContext = {
      ...makeContext(rootEvent),
      schedule: (type, at, subjects, payload) => {
        const ev = makeEvent(type, at, null, subjects, payload)
        schedule(ev as EngineEvent)
        return ev
      },
      requestDecision: (dp, request, subjects, opts) => decisions.request(root, dp, request, subjects, opts),
    }
    prefill.start(root)
    while (status === 'ready' && state.prefill && step()) {
      // run the pre-run phase while it needs no async reply
    }
  }

  return {
    config,
    seed,
    get status() {
      return status
    },
    get now() {
      return state.now
    },
    get firstError() {
      return firstError
    },
    get asyncMode() {
      return decisions.asyncMode
    },
    query,
    pendingExternalDecisions: () =>
      decisions
        .pendingExternal()
        .map((r) => ({ ...r, requestSeq: byId.get(r.requestEventId)?.seq ?? -1 }))
        .sort((a, b) => a.requestSeq - b.requestSeq),
    settleExternalDecision: (correlationId, outcome, wallMs = 0) => decisions.settleExternal(correlationId, outcome, wallMs),
    step,
    runUntil,
    runUntilAsync,
    // structuredClone, not clone(): a large run's snapshot is past the string limit JSON.stringify hits (about 512 MB).
    snapshot: () =>
      structuredClone({
        kind: 'terminal-twin-snapshot',
        schemaVersion: SNAPSHOT_SCHEMA_VERSION,
        engineVersion: ENGINE_VERSION,
        config,
        seed,
        status,
        firstError,
        invariants,
        state,
        log,
      }),
    restore(snapshot, restoreOptions) {
      const compat = checkSnapshotCompat(snapshot)
      if (!compat.ok) throw new SnapshotCompatError(compat)
      const copy = restoreOptions?.adopt ? snapshot : structuredClone(snapshot)
      state = copy.state
      log = copy.log
      byId = new Map(log.map((e) => [e.id, e]))
      status = copy.status
      firstError = copy.firstError
      invariants = { ...copy.invariants, enabled: invariantsEnabled }
      tracker.reset()
      decisions.reset()
      prefill.reset()
      collectorSeeded = Boolean(state.prefillCells)
      collector = newCollector()
      for (const ev of log) feed(ev)
    },
    why(eventId) {
      const chain: EngineEvent[] = []
      let ev = byId.get(eventId)
      if (!ev) throw new Error(`why: event ${eventId} is not in the log`)
      while (ev) {
        chain.push(ev)
        ev = ev.causedBy === null ? undefined : byId.get(ev.causedBy)
      }
      return chain
    },
    subscribe(fn, filter) {
      const entry = { fn, types: filter?.types ? new Set(filter.types) : undefined }
      listeners.add(entry)
      return () => listeners.delete(entry)
    },
    inject(type, at, subjects, payload) {
      const ev = makeEvent(type, at, null, subjects, payload)
      schedule(ev as EngineEvent)
      return ev
    },
    eventLog: () => log,
    eventLogHash: () => hashDigest(state.logHash),
    kpiReport: () => {
      const report = buildKpiReport(state, log.length)
      // time per operational state and handovers come from the collector (measured period)
      const totals = collector.shcTotals(measuredNow())
      for (const [id, k] of Object.entries(report.horizontal?.shcs ?? {})) Object.assign(k, totals[id])
      return report
    },
    kpiSeries: () => collector.report(measuredNow()),
    invariantReport: () => clone(invariants),
    cranePlan: (vesselId) => readCranePlan({ state, config }, vesselId),
    estimateCranes: (vesselId, cranes) => estimateCranes({ state, config }, vesselId, cranes),
    nextCranePlanReply,
    cranePlanProblem: (reply) => {
      const ev = nextCranePlanReply()
      return ev?.payload.decisionPoint === 'cranePlan' ? cranePlanProblem({ state, config }, ev.payload.request, reply) : 'no crane plan is due'
    },
    substituteCranePlan(reply) {
      const ev = nextCranePlanReply()
      if (ev?.payload.decisionPoint !== 'cranePlan') throw new Error('substituteCranePlan: the next event is no crane plan reply')
      ev.payload = { ...ev.payload, handler: 'substitute', reply }
    },
    recordTrucks() {
      if (state.landside) state.landside.truckRecord = []
    },
    truckRecord: () => state.landside?.truckRecord ?? [],
    followTrucks(draws) {
      if (state.landside) state.landside.truckScript = { draws, at: 0, otherBox: 0, otherErrand: 0 }
    },
    trucksFollowed: () => {
      const s = state.landside?.truckScript
      return { came: s?.at ?? 0, otherBox: s?.otherBox ?? 0, otherErrand: s?.otherErrand ?? 0 }
    },
    bayTransfers: (vesselId) => boundaryTransfers(state, vesselId).map((transfer) => ({ transfer, problem: bayTransferProblem({ state, config }, transfer), cranes: transferredCranes(state, state.cranePlans[vesselId], transfer) })),
    ascOutageProblem: (ascId, durationS) => ascOutageProblem(state, ascId, durationS),
    ascOutage: () => ascOutageView({ state, config }),
    planAccuracy: () => planAccuracy(state),
    predictedReady: () => predictedReady({ state, config }),
    invariantStats: () => ({ ...tracker.stats, wallMs: invariantWallMs }),
  }
}

/** Create a simulation from a snapshot (config and seed come from the snapshot). */
export function restoreSimulation(
  snapshot: SimSnapshot,
  handlers: Partial<HandlerSet> = {},
  options: Omit<SimulationOptions, 'seed'> = {},
  restoreOptions?: { adopt?: boolean },
): Simulation {
  const sim = createSimulation(snapshot.config, handlers, { ...options, seed: snapshot.seed, skipPreRun: true })
  sim.restore(snapshot, restoreOptions)
  return sim
}
