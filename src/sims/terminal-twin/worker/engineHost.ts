/**
 * Engine host: owns one Simulation (public engine API only) and serves
 * WorkerRequests, collecting a compact Delta of what changed. Used by the
 * Web Worker entry (`engine.worker.ts`); it has no worker or DOM globals.
 */
import { firstBreakpointHit, type Breakpoint } from '../modules/breakpoints'
import { collectBayViewData } from '../modules/bayViewData'
import { craneBoxWait } from '../modules/craneBoxWait'
import { createGateBookReader } from '../modules/gateBookings'
import type { EquipmentData } from '../modules/infoEquipment'
import { collectOverview, type OverviewData } from '../modules/infoOverview'
import { PERIOD_S } from '../modules/infoPeriod'
import { collectQuayCranes } from '../modules/quayCranes'
import { collectShuttles, shuttlesByCrane } from '../modules/shuttles'
import { collectLandWork } from '../modules/landWork'
import { collectTrains } from '../modules/trains'
import { landMachines } from '../modules/landMachines'
import { collectYard, startAges } from '../modules/yardBlocks'
import { collectYardCranes, yardCraneIds, type YardCranesData } from '../modules/yardCranes'
import { createCraneWorkReader } from './craneWork'
import { createShuttleWorkReader } from './shuttleWork'
import { createYardCraneReader } from './yardCraneWork'
import { collectVesselStatusInput, type MovesCount } from '../modules/vesselStatus'
import { blockFillPct } from '../modules/dashboardModel'
import { boxWaits, isCassetteTractorId, buildTimeline, createSimulation, hashDigest, exportRun, headlineKpis, highlightsOf, isLandCarrierId, summarizeRun, type EngineEvent, type Simulation, type TrainState } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import { HALF_OFFSET_M } from '../scenario/vesselClasses'
import {
  EVENT_SUMMARY_CAP,
  hatchChangeOf,
  summarizeEvent,
  DEFAULT_CHECKPOINT_S,
  type BreakpointHit,
  type Checkpoint,
  type CustodyChange,
  type DashboardData,
  type Delta,
  type EngineInfo,
  type EventSummary,
  type MotionPlan,
  type QueryKind,
  type ReplayResult,
  type WorkerReply,
  type ShownPoint,
  type WorkerRequestMessage,
} from './protocol'

function emptyDelta(): Delta {
  return { newContainers: [], motion: [], custody: [], entities: [], reservations: [], events: [], eventCounts: {}, breakpoint: null }
}

/** Keep only the latest entry per key (order of last occurrence). */
function latestBy<T>(items: T[], key: (item: T) => string): T[] {
  const map = new Map<string, T>()
  for (const item of items) {
    const k = key(item)
    map.delete(k)
    map.set(k, item)
  }
  return [...map.values()]
}

const isDrive = (s: MotionPlan['segments'][number]) => s.axis === 'x' || s.axis === 'z'

/**
 * Compact motion plans to the latest segment of each axis per entity. (The
 * latest plan alone may lack an axis, e.g. a hoist-only plan after a gantry
 * move, which would leave the scene at the crane's initial gantry position.)
 * When the latest plan drives (x or z), all drive legs of the plan before it are kept too: the engine plans ahead, so
 * at the end of a jump a truck may still stand where that plan left it, and its heading comes from those legs.
 */
function compactMotion(plans: MotionPlan[]): MotionPlan[] {
  // Per entity: its latest plan whole (an SHC trip is one multi-segment plan that is still
  // being driven), plus the latest earlier segment of every axis that plan does not move.
  const byEntity = new Map<string, { latest: MotionPlan['segments']; earlier: Map<string, MotionPlan['segments'][number]>; drives: MotionPlan['segments'] }>()
  for (const plan of plans) {
    const entry = byEntity.get(plan.entityId) ?? { latest: [], earlier: new Map(), drives: [] }
    if (entry.latest.some(isDrive)) entry.drives = entry.latest.filter(isDrive)
    for (const seg of entry.latest) entry.earlier.set(seg.axis, seg)
    entry.latest = plan.segments
    byEntity.delete(plan.entityId)
    byEntity.set(plan.entityId, entry)
  }
  return [...byEntity.entries()].map(([entityId, { latest, earlier, drives }]) => {
    const moved = new Set(latest.map((s) => s.axis))
    const before = latest.some(isDrive) ? drives : []
    const kept = [...before, ...[...earlier.values()].filter((s) => !moved.has(s.axis) && !before.includes(s))]
    return { entityId, segments: [...kept, ...latest].sort((a, b) => a.t0 - b.t0) }
  })
}

/**
 * Events that change the state of equipment they do not name in their subjects (found by comparing with the full scan,
 * `host-named-entities.test.ts`): all equipment of the listed kinds is read after them. A decision resolving can wake anything.
 */
const WAKES: Partial<Record<EngineEvent['type'], 'all' | ('sts' | 'shc' | 'asc')[]>> = {
  StsGrounded: ['shc'],
  AscDroppedAtWtp: ['shc'],
  AscPicked: ['shc'],
  ShcCleared: ['asc'],
  ShcPicked: ['sts'],
  StsPicked: ['sts'],
  DecisionResolved: 'all',
}

/** Reply info before any scenario is loaded (only settings requests are served then). */
/**
 * Events after which a vessel's moves done or total can change (#427), so the host re-counts that vessel's packages on
 * these only: a lift starts (done counts from the lift: the crane's work queue shrinks), the vessel berths (its packages
 * are made), its crane plan resolves (packages made or re-split), a package changes status.
 */
const RECOUNT_EVENTS: ReadonlySet<EngineEvent['type']> = new Set<EngineEvent['type']>([
  'StsMoveStarted',
  'StsLoadStarted',
  'VesselBerthed',
  'WorkPackageReleased',
  'WorkPackageStarted',
  'WorkPackageCompleted',
])
const recountsMoves = (ev: EngineEvent): boolean =>
  RECOUNT_EVENTS.has(ev.type) || (ev.type === 'DecisionResolved' && ev.payload.decisionPoint === 'cranePlan')

const NO_INFO: EngineInfo = { now: 0, status: 'ready', endT: null, endReason: null, eventsTotal: 0, movesCompleted: 0, vesselsCompleted: 0, eventLogHash: '', firstError: null }

export function createEngineHost(options: { fullScan?: boolean } = {}) {
  /** Read every entity after every event, as before #253 (tests compare it with the cut-down observation). */
  const fullScan = options.fullScan === true
  /** Changes the end-of-request sweep found that no event had named (should stay 0). */
  let missed = 0
  let stsIds: string[] = []
  let shcIds: string[] = []
  let ascIds: string[] = []
  let vesselIds: string[] = []
  let kindOf = new Map<string, 'sts' | 'shc' | 'asc'>()
  let indexOf = new Map<string, number>()
  let vesselIndex = new Map<string, number>()
  let sim: Simulation | null = null
  let loaded: { config: ScenarioConfig; seed: number } | null = null
  let delta = emptyDelta()
  let motionRefs = new Map<string, unknown>()
  let statusRefs = new Map<string, string>()
  let lastReservationId = -1
  /** The train each booked box was on when it was last read. */
  let trainOf = new Map<string, string>()
  /** Containers created during the run that the scene has been told about. */
  const announced = new Set<string>()
  let breakpoints: Breakpoint[] = []
  /** The breakpoint the engine stands at; null once it has gone on. */
  let standing: BreakpointHit | null = null
  /** Rewind points of the current timeline (TT-17). */
  let checkpoints: Checkpoint[] = []
  let checkpointS = DEFAULT_CHECKPOINT_S
  let prevHash = ''
  /** Truck visits for the gatehouse panel; reads the event log from where it left off, so a new log needs a new reader. */
  let gateBook = createGateBookReader()
  const gateBookReader = (s: Simulation) => createGateBookReader(s.query.landCarriers().length > 0 ? { places: s.query.transferStalls().map((x) => x.id), carriers: s.query.landCarriers().map((x) => x.id) } : null)
  const craneWork = createCraneWorkReader()
  const yardCraneWork = createYardCraneReader()
  const shuttleWork = createShuttleWorkReader()
  let yardAges = new Map<string, number>()

  /** Stop predicate of every run: records the first breakpoint an event hits (the run stops after it). */
  function stopAtBreakpoint(ev: EngineEvent): boolean {
    const bp = firstBreakpointHit(breakpoints, ev)
    if (!bp) return false
    standing = delta.breakpoint = { breakpointId: bp.id, event: summarizeEvent(ev) }
    return true
  }

  /** The first event of a type after the displayed one that the engine has already processed (it runs ahead of the display). */
  function passedEvent(s: Simulation, type: EngineEvent['type'], after: ShownPoint): EngineEvent | null {
    const log = s.eventLog()
    let i = log.length
    while (i > 0 && log[i - 1].t > after.t) i--
    if (after.eventId !== null) {
      // at one instant several events can match: go on behind the one shown last
      let k = i
      while (k > 0 && log[k - 1].t === after.t && log[k - 1].id !== after.eventId) k--
      if (k > 0 && log[k - 1].id === after.eventId) i = k
    }
    for (; i < log.length; i++) if (log[i].type === type) return log[i]
    return null
  }

  async function runToEvent(type: EngineEvent['type'], after: ShownPoint): Promise<EventSummary | null> {
    const s = requireSim()
    const passed = passedEvent(s, type, after)
    // the look-ahead stopped at a breakpoint the display has not reached: it still counts, for this run or for Play after it
    const ahead = standing && standing.event.t > after.t && standing.event.id !== passed?.id ? standing : null
    if (ahead) delta.breakpoint = ahead
    if (passed) return summarizeEvent(passed)
    if (ahead) return null
    standing = null
    let found: EngineEvent | null = null
    await s.runUntilAsync({
      predicate: (ev) => {
        if (ev.type !== type) return stopAtBreakpoint(ev)
        found = ev
        return true
      },
    })
    compactDelta()
    return found && summarizeEvent(found)
  }

  function observe(ev: EngineEvent): void {
    if (!sim) return
    // rewind points: every boundary this event passes, with the log as it stood before it
    while (ev.t >= (checkpoints.length + 1) * checkpointS) {
      checkpoints.push({ t: (checkpoints.length + 1) * checkpointS, events: sim.eventLog().length - 1, hash: prevHash })
    }
    prevHash = sim.eventLogHash()
    delta.events.push(summarizeEvent(ev))
    if (delta.events.length > EVENT_SUMMARY_CAP * 2) delta.events.splice(0, delta.events.length - EVENT_SUMMARY_CAP)
    delta.eventCounts[ev.type] = (delta.eventCounts[ev.type] ?? 0) + 1
    for (const id of ev.subjects.containers ?? []) {
      const box = sim.query.container(id)
      // a box created while the run is going (a truck brings it): the scene registers it, with its first custody, before anything else
      const first = box.custodyHistory[0]
      if (first.eventId !== null && !announced.has(id)) {
        announced.add(id)
        ;(delta.newContainers ??= []).push({ id, size: box.size, line: box.line, full: box.full, isoType: box.props?.isoType, heavy: box.props?.weightClass === 'HEAVY', props: box.props })
        const firstChange: CustodyChange = { containerId: id, t: first.t, owner: { ...first.owner }, eventId: first.eventId }
        if (first.owner.kind === 'wagon' && first === box.custodyHistory[box.custodyHistory.length - 1]) firstChange.baseY = sim.query.wagonBaseY(first.owner.id)
        if (first.owner.kind === 'yardSlot' && first === box.custodyHistory[box.custodyHistory.length - 1]) firstChange.baseY = sim.query.yardSlotBaseY(first.owner.id)
        delta.custody.push(firstChange)
      }
      const last = box.custodyHistory[box.custodyHistory.length - 1]
      if (last && last.eventId === ev.id) {
        const change: CustodyChange = { containerId: id, t: last.t, owner: { ...last.owner }, eventId: last.eventId }
        if (last.owner.kind === 'groundPosition') {
          change.x =
            ev.type === 'StsGrounded' || ev.type === 'ShcDroppedAtGround'
              ? ev.payload.x
              : sim.query.sts(sim.query.groundPosition(last.owner.id).stsId).gantryX
        }
        if (last.owner.kind === 'wagon') change.baseY = sim.query.wagonBaseY(last.owner.id)
        if (last.owner.kind === 'yardSlot') change.baseY = sim.query.yardSlotBaseY(last.owner.id)
        if (last.owner.kind === 'sts' && ev.type === 'StsPicked' && ev.payload.twin) {
          change.dx = id === ev.payload.twin.containerId ? HALF_OFFSET_M : -HALF_OFFSET_M
        }
        if (last.owner.kind === 'shc' && ev.type === 'ShcPicked' && ev.payload.twin) {
          change.dx = id === ev.payload.twin.containerId ? -HALF_OFFSET_M : HALF_OFFSET_M // the aft box is the twin
        }
        delta.custody.push(change)
      }
    }
    const hatchChange = hatchChangeOf(ev)
    if (hatchChange) (delta.hatch ??= []).push(hatchChange)
    // a hatch panel is lifted with the spreader at 40 ft
    if (ev.type === 'StsHatchStarted') (delta.nextLifts ??= []).push({ equipmentId: ev.payload.stsId, t: ev.t, count: 1, size: '40' })
    if (ev.type === 'AscJobAssigned' || ev.type === 'ShcJobAssigned' || ev.type === 'LandCarrierAssigned' || ev.type === 'StackerAssigned' || ev.type === 'StsMoveStarted' || ev.type === 'StsLoadStarted') {
      const boxes = ev.subjects.containers ?? []
      const equipmentId = ev.subjects.equipment?.[0]
      if (equipmentId && boxes.length > 0) (delta.nextLifts ??= []).push({ equipmentId, t: ev.t, count: boxes.length, size: sim.query.container(boxes[boxes.length - 1]).size })
    }
    // Equipment and vessels: only those the event names (#253), in the order of the full scan. The full scan runs at each request boundary (below).
    const named = namedEntities(ev)
    for (const kind of EQUIPMENT_KINDS) for (const id of named[kind]) scanEquipment(kind, sim, id, ev.t)
    if (ev.type.startsWith('Cassette') || ev.type.startsWith('Truck')) scanCassetteTractors(sim, ev.t)
    if (ev.type.startsWith('Truck') || ev.type.startsWith('Cassette') || ev.type === 'AscJobAssigned') {
      for (const truck of sim.query.trucks()) {
        if (motionRefs.get(truck.id) !== truck.motion) {
          motionRefs.set(truck.id, truck.motion)
          if (truck.motion.length > 0) delta.motion.push({ entityId: truck.id, segments: truck.motion.map((m) => ({ ...m })) })
        }
        const key = `truck:${truck.id}`
        if (statusRefs.get(key) !== truck.status) {
          statusRefs.set(key, truck.status)
          const first = truck.legs[0]
          delta.entities.push({ kind: 'truck', id: truck.id, t: ev.t, status: truck.status, loadSize: first ? sim.query.container(first.containerId).size : undefined })
        }
      }
      if (ev.type === 'TruckDeparted') {
        const id = ev.payload.truckId
        motionRefs.delete(id)
        statusRefs.delete(`truck:${id}`)
        delta.entities.push({ kind: 'truck', id, t: ev.t, status: 'gone' })
      }
    }
    if (ev.type === 'ScenarioStarted' || ev.type === 'TrainListClosed' || ev.type === 'TrainBoxMoved') scanBookings(sim)
    if (ev.type.startsWith('Train') || ev.type.startsWith('Stacker') || ev.type === 'ScenarioStarted') scanRail(sim, ev.t) // tracks are given out at the start (#602)
    for (const r of sim.query.reservationsAfter(lastReservationId)) {
      lastReservationId = r.id
      delta.reservations.push({ ...r })
    }
    // a vessel's moves change with its packages and STS lifts (#427): re-count them on those events only
    const recount = recountsMoves(ev)
    for (const id of named.vessels) scanVessel(sim, id, ev.t, recount)
    if (recount && 'vesselId' in ev.payload && typeof ev.payload.vesselId === 'string' && vesselIndex.has(ev.payload.vesselId) && !named.vessels.includes(ev.payload.vesselId)) {
      scanVessel(sim, ev.payload.vesselId, ev.t, true)
    }
  }

  /** Boxes that go by train, or no longer do, since the last read. */
  function scanBookings(s: Simulation): void {
    const now = new Map(s.query.trains().flatMap((train) => Object.values(train.boxes).filter((b) => b.way === 'out').map((b) => [b.containerId, train.id] as const)))
    for (const id of new Set([...now.keys(), ...trainOf.keys()])) {
      if (now.get(id) === trainOf.get(id)) continue
      const { outbound, plannedDepartureS } = s.query.container(id).props
      ;(delta.bookings ??= []).push({ containerId: id, outbound: { ...outbound }, plannedDepartureS })
    }
    trainOf = now
  }

  /** Trains and reach stackers (#564) whose motion or status changed since they were last read. */
  function scanRail(s: Simulation, t: number): void {
    for (const [kind, units] of [['train', s.query.trains()], ['stacker', s.query.stackers()]] as const)
      for (const unit of units) {
        if (motionRefs.get(unit.id) !== unit.motion) {
          motionRefs.set(unit.id, unit.motion)
          if (unit.motion.length > 0) delta.motion.push({ entityId: unit.id, segments: unit.motion.map((m) => ({ ...m })) })
        }
        const key = `${kind}:${unit.id}`
        const track = kind === 'train' ? ((unit as TrainState).track ?? undefined) : undefined
        const seen = track === undefined ? unit.status : `${unit.status}@${track}`
        if (statusRefs.get(key) === seen) continue
        statusRefs.set(key, seen)
        delta.entities.push({ kind, id: unit.id, t, status: unit.status, track })
      }
  }

  /** The tractors that move cassettes (#602): a tractor under one drives as the cassette does. */
  function scanCassetteTractors(s: Simulation, t: number): void {
    for (const unit of s.query.cassetteTractors()) {
      const motion = unit.status === 'towing' ? s.query.truck(unit.cassetteId as string).motion : unit.motion
      if (motion.length > 0 && motionRefs.get(unit.id) !== motion) {
        motionRefs.set(unit.id, motion)
        delta.motion.push({ entityId: unit.id, segments: motion.map((m) => ({ ...m, entityId: unit.id })) })
      }
      const key = `truck:${unit.id}`
      if (statusRefs.get(key) === unit.status) continue
      statusRefs.set(key, unit.status)
      delta.entities.push({ kind: 'truck', id: unit.id, t, status: unit.status })
    }
  }

  type EquipmentKind = 'sts' | 'shc' | 'asc'

  /** A shuttle carrier of the ships or, on a terminal with a handover area (#577), of the trucks. */
  const shuttle = (s: Simulation, id: string) => (isLandCarrierId(id) ? s.query.landCarrier(id) : s.query.shc(id))

  /** Report an STS, SHC or ASC whose motion or status changed since it was last read. */
  function scanEquipment(kind: EquipmentKind, s: Simulation, id: string, t: number): void {
    const unit = kind === 'shc' ? shuttle(s, id) : s.query[kind](id)
    if (motionRefs.get(id) !== unit.motion) {
      motionRefs.set(id, unit.motion)
      if (unit.motion.length > 0) delta.motion.push({ entityId: id, segments: unit.motion.map((m) => ({ ...m })) })
    }
    const key = `${kind}:${id}`
    if (statusRefs.get(key) !== unit.status) {
      statusRefs.set(key, unit.status)
      delta.entities.push({ kind, id, t, status: unit.status })
    }
  }

  const EQUIPMENT_KINDS: readonly EquipmentKind[] = ['sts', 'shc', 'asc']
  const idsOfKind = (kind: EquipmentKind): string[] => (kind === 'sts' ? stsIds : kind === 'shc' ? shcIds : ascIds)

  /** `recount`: also re-count the vessel's planned moves (its work packages); the end-of-request sweep does not. */
  function scanVessel(s: Simulation, id: string, t: number, recount = false): void {
    const vessel = s.query.vessel(id)
    const key = `vessel:${id}`
    const firstMoveS = s.query.vesselFirstMoveS(id)
    const moveKey = `vesselMove:${id}`
    const moved = firstMoveS !== null && statusRefs.get(moveKey) !== 'seen'
    // every vessel entry carries the counts, so the one a compacted delta keeps has them too
    const countsKey = `vesselMoves:${id}`
    let moves = recount ? vesselMoves(s, id) : null
    // a vessel never reported counts as 0/0, so the first scan does not report it for its counts alone (#253)
    const recounted = moves !== null && (statusRefs.get(countsKey) ?? '0/0') !== `${moves.done}/${moves.total}`
    if (statusRefs.get(key) !== vessel.status || moved || recounted) {
      moves ??= vesselMoves(s, id)
      statusRefs.set(key, vessel.status)
      statusRefs.set(countsKey, `${moves.done}/${moves.total}`)
      if (firstMoveS !== null) statusRefs.set(moveKey, 'seen')
      delta.entities.push({ kind: 'vessel', id, t, status: vessel.status, berthX: vessel.berthX, firstMoveS, moves })
    }
  }

  /** A vessel's moves done and total over its work packages, the planned call size before the split (the inspector's figures, `collectVesselStatusInput`). */
  function vesselMoves(s: Simulation, id: string): MovesCount {
    return collectVesselStatusInput(s.query, s.config, id).moves
  }

  /** Equipment and vessels an event names in its subjects, each kind in configuration order. */
  function namedEntities(ev: EngineEvent): { sts: string[]; shc: string[]; asc: string[]; vessels: string[] } {
    const out = { sts: [] as string[], shc: [] as string[], asc: [] as string[], vessels: [] as string[] }
    if (fullScan) {
      for (const k of EQUIPMENT_KINDS) out[k] = [...idsOfKind(k)]
      out.vessels = [...vesselIds]
      return out
    }
    const wakes = WAKES[ev.type]
    if (wakes === 'all') {
      for (const k of EQUIPMENT_KINDS) out[k] = [...idsOfKind(k)]
      out.vessels = [...vesselIds]
      return out
    }
    for (const id of ev.subjects.equipment ?? []) {
      const k = kindOf.get(id)
      if (k && !wakes?.includes(k)) out[k].push(id)
    }
    for (const id of ev.subjects.vessels ?? []) if (vesselIndex.has(id)) out.vessels.push(id)
    // equipment of another kind this event type wakes without naming it: all of that kind
    for (const k of EQUIPMENT_KINDS) if (wakes?.includes(k)) out[k] = [...idsOfKind(k)]
    for (const k of EQUIPMENT_KINDS) if (out[k].length > 1) out[k].sort((x, y) => indexOf.get(x)! - indexOf.get(y)!)
    if (out.vessels.length > 1) out.vessels.sort((x, y) => vesselIndex.get(x)! - vesselIndex.get(y)!)
    return out
  }

  /** The safety net: every STS, SHC, ASC and vessel is read once at the end of each request, so a change no event named is still reported. Counts the changes it finds into `missed`; returns nothing. */
  function sweepAll(s: Simulation): void {
    const before = delta.motion.length + delta.entities.length
    const t = s.now
    for (const kind of EQUIPMENT_KINDS) for (const id of idsOfKind(kind)) scanEquipment(kind, s, id, t)
    for (const id of vesselIds) scanVessel(s, id, t)
    scanRail(s, t)
    scanCassetteTractors(s, t)
    missed += delta.motion.length + delta.entities.length - before
  }

  let strictChecks = false
  const strictOf = (req: { strict?: boolean }): boolean => req.strict === true

  function start(config: ScenarioConfig, seed: number): void {
    // the browser checks invariants by sweeps only (#252): per-event checking was the largest engine cost; "strict checks" restores it
    standing = null
    sim = createSimulation(config, {}, { seed, invariants: { perEvent: strictChecks } })
    loaded = { config, seed }
    yardAges = startAges(sim.query)
    announced.clear()
    checkpoints = []
    gateBook = gateBookReader(sim)
    indexEntities(sim, config)
    seedRefs(sim, config)
    sim.subscribe(observe)
  }

  function indexEntities(s: Simulation, config: ScenarioConfig): void {
    stsIds = config.sts.map((x) => x.id)
    shcIds = [...(config.shcs ?? []), ...s.query.landCarriers()].map((x) => x.id)
    ascIds = s.query.ascs().map((x) => x.id)
    vesselIds = config.vessels.map((v) => v.id)
    kindOf = new Map()
    indexOf = new Map()
    for (const [kind, ids] of [['sts', stsIds], ['shc', shcIds], ['asc', ascIds]] as const) {
      ids.forEach((id, i) => {
        kindOf.set(id, kind)
        indexOf.set(id, i)
      })
    }
    vesselIndex = new Map(vesselIds.map((id, i) => [id, i]))
  }

  /** Remember the current state of every entity, so only later changes go into deltas. */
  function seedRefs(s: Simulation, config: ScenarioConfig): void {
    motionRefs = new Map()
    statusRefs = new Map()
    for (const x of config.sts) {
      motionRefs.set(x.id, s.query.sts(x.id).motion)
      statusRefs.set(`sts:${x.id}`, s.query.sts(x.id).status)
    }
    for (const v of config.vessels) statusRefs.set(`vessel:${v.id}`, s.query.vessel(v.id).status)
    for (const c of [...(config.shcs ?? []).map((x) => s.query.shc(x.id)), ...s.query.landCarriers()]) {
      motionRefs.set(c.id, c.motion)
      statusRefs.set(`shc:${c.id}`, c.status)
    }
    for (const asc of s.query.ascs()) {
      motionRefs.set(asc.id, asc.motion)
      statusRefs.set(`asc:${asc.id}`, asc.status)
    }
    for (const x of s.query.trains()) statusRefs.set(`train:${x.id}`, x.status)
    for (const x of [...s.query.trains(), ...s.query.stackers()]) motionRefs.set(x.id, x.motion)
    for (const x of s.query.stackers()) statusRefs.set(`stacker:${x.id}`, x.status)
    for (const x of s.query.cassetteTractors()) statusRefs.set(`truck:${x.id}`, x.status)
    lastReservationId = -1
    trainOf = new Map()
    prevHash = s.eventLogHash()
  }

  /** Compact the delta of a flat-out run (latest state per entity only). */
  function compactDelta(): void {
    delta.motion = compactMotion(delta.motion)
    delta.custody = latestBy(delta.custody, (c) => c.containerId)
    if (delta.bookings) delta.bookings = latestBy(delta.bookings, (b) => b.containerId)
    if (delta.hatch) delta.hatch = latestBy(delta.hatch, (c) => c.panelId)
    if (delta.nextLifts) delta.nextLifts = latestBy(delta.nextLifts, (l) => l.equipmentId)
    delta.entities = latestBy(delta.entities, (e) => `${e.kind}:${e.id}`)
    delta.reservations = delta.reservations.filter((r) => r.to > requireSim().now)
  }

  /** Start the scenario and replay `events` events (no breakpoints); the delta holds everything the scene needs. */
  async function replay(config: ScenarioConfig, seed: number, events: number): Promise<Simulation> {
    start(config, seed)
    const s = requireSim()
    if (events > 0) await s.runUntilAsync({ maxEvents: events })
    return s
  }

  function requireSim(): Simulation {
    if (!sim) throw new Error('No scenario loaded')
    return sim
  }

  function info(s: Simulation): EngineInfo {
    const log = s.eventLog()
    const last = log[log.length - 1]
    const ended = last?.type === 'ScenarioEnded' ? last : null
    const completed = s.query.completed() // not kpiReport(): this runs after every request
    return {
      now: s.now,
      status: s.status,
      endT: ended ? ended.t : null,
      endReason: ended ? ended.payload.reason : null,
      eventsTotal: log.length,
      movesCompleted: completed.moves,
      vesselsCompleted: completed.vessels,
      eventLogHash: s.eventLogHash(),
      firstError: s.firstError ? s.firstError.message : null,
    }
  }

  async function serve(req: WorkerRequestMessage): Promise<unknown> {
    switch (req.op) {
      case 'load':
        strictChecks = strictOf(req)
        start(req.config, req.seed)
        return null
      case 'reset':
        if (!loaded) throw new Error('No scenario loaded')
        start(loaded.config, loaded.seed)
        return null
      case 'advance':
        // Async variant: awaits Promise handlers (pause mode) instead of stalling the horizon.
        standing = null
        return requireSim().runUntilAsync({ time: req.to, predicate: stopAtBreakpoint })
      case 'run': {
        standing = null
        const result = await requireSim().runUntilAsync({ ...req.condition, predicate: stopAtBreakpoint })
        compactDelta()
        return result
      }
      case 'runToEvent':
        return runToEvent(req.type, req.after)
      case 'step': {
        standing = null
        const ev = requireSim().step()
        if (ev) stopAtBreakpoint(ev)
        return ev ? summarizeEvent(ev) : null
      }
      case 'setBreakpoints': {
        breakpoints = req.breakpoints.map((b) => ({ ...b }))
        if (!breakpoints.some((b) => b.id === standing?.breakpointId)) standing = null
        return null
      }
      case 'inject': {
        const s = requireSim()
        return summarizeEvent(s.inject(req.type, req.at, req.subjects, req.payload as never) as EngineEvent)
      }
      case 'snapshot':
        return requireSim().snapshot()
      case 'setCheckpointInterval':
        if (!(req.seconds > 0)) throw new Error('Rewind interval must be positive')
        checkpointS = req.seconds
        return null
      case 'rewind': {
        if (!loaded) throw new Error('No scenario loaded')
        const s = await replay(loaded.config, loaded.seed, req.events)
        compactDelta()
        return { hashMatched: s.eventLogHash() === req.hash } satisfies ReplayResult
      }
      case 'restore': {
        const snap = req.snapshot
        strictChecks = strictOf(req)
        const s = await replay(snap.config, snap.seed, snap.log.length)
        const hashMatched = s.eventLogHash() === hashDigest(snap.state.logHash)
        // the replay taught the scene the history; the snapshot's exact state (now, queue, injected events) wins
        s.restore(snap)
        gateBook = gateBookReader(s)
        seedRefs(s, snap.config)
        compactDelta()
        return { hashMatched } satisfies ReplayResult
      }
      case 'why':
        return requireSim().why(req.eventId)
      case 'export':
        return exportRun(requireSim(), req.kind)
      case 'query':
        return query(requireSim(), req.kind, req.id, req.at)
    }
  }

  const quayCranes = (s: Simulation, nowS: number) => collectQuayCranes(s.query, s.config, craneWork.cranes(s.eventLog()), nowS, shuttlesByCrane(s.query, shuttleWork.shuttles(s.eventLog()), nowS))
  const shuttles = (s: Simulation, nowS: number) => collectShuttles(s.query, s.config, shuttleWork.shuttles(s.eventLog()), nowS)
  const yardCranes = (s: Simulation, nowS: number) => collectYardCranes(s.query, s.config, yardCraneWork(s.eventLog()), craneWork.cranes(s.eventLog()), nowS)

  const yard = (s: Simulation, nowS: number) => collectYard(s.query, s.config, yardCraneWork(s.eventLog()), craneWork.cranes(s.eventLog()), yardAges, nowS)

  /** `cranes`: the yard cranes' data, when the caller has it already. */
  function equipment(s: Simulation, nowS: number, cranes?: YardCranesData): EquipmentData {
    return {
      nowS,
      periodS: Math.min(PERIOD_S, nowS),
      quay: s.config.sts.length > 0 ? quayCranes(s, nowS) : null,
      shuttles: (s.config.shcs ?? []).length > 0 ? shuttles(s, nowS) : null,
      yard: cranes ?? (yardCraneIds(s.config).length > 0 ? yardCranes(s, nowS) : null),
    }
  }

  function landMachinesAt(s: Simulation, nowS: number): Pick<EquipmentData, 'land'> {
    const places = gateBook.read(s.eventLog(), s.query.appointmentBook()).handover
    return places ? { land: landMachines(places, s.config.rail ? collectTrains(s.query, s.config, nowS) : null, nowS, Math.min(PERIOD_S, nowS)) } : {}
  }

  function overview(s: Simulation, nowS: number): OverviewData {
    const blocks = yardCraneIds(s.config).length > 0 ? yard(s, nowS) : null
    return collectOverview(s.query, s.config, equipment(s, nowS, blocks?.cranes), blocks, gateBook.read(s.eventLog(), s.query.appointmentBook()), craneWork.cranes(s.eventLog()))
  }

  function query(s: Simulation, kind: QueryKind, id?: string, at?: number): unknown {
    const need = () => {
      if (!id) throw new Error(`query ${kind} needs an id`)
      return id
    }
    switch (kind) {
      case 'container':
        return s.query.container(need())
      case 'containers':
        return s.query.containers().map((c) => ({ id: c.id, size: c.size, line: c.line, custody: c.custody }))
      case 'vessel':
        return s.query.vessel(need())
      case 'vessels':
        return s.config.vessels.map((v) => s.query.vessel(v.id))
      case 'bayView':
        return collectBayViewData(s.query, need(), s.config)
      case 'planAccuracy':
        return s.planAccuracy()
      case 'cranePlan':
        return s.cranePlan(need())
      case 'craneWork':
        return craneWork.vessel(s.eventLog(), need())
      case 'quayCranes':
        return quayCranes(s, at ?? s.now)
      case 'shuttles':
        return shuttles(s, at ?? s.now)
      case 'yardCranes':
        return yardCranes(s, at ?? s.now)
      case 'equipment':
        return { ...equipment(s, at ?? s.now), ...landMachinesAt(s, at ?? s.now) }
      case 'overview':
        return overview(s, at ?? s.now)
      case 'yard':
        return yard(s, at ?? s.now)
      case 'vesselStatus':
        return collectVesselStatusInput(s.query, s.config, need())
      case 'vesselSlots':
        return s.query.vesselSlots(id)
      case 'sts':
        return s.query.sts(need())
      case 'stsList':
        return s.config.sts.map((x) => s.query.sts(x.id))
      case 'groundPosition':
        return s.query.groundPosition(need())
      case 'shc':
        return shuttle(s, need())
      case 'shcList':
        return [...s.query.shcs(), ...s.query.landCarriers()]
      case 'shcJobs':
        return s.query.shcJobs()
      case 'landJobs':
        return s.query.landJobs()
      case 'wtpPad':
        return s.query.wtpPad(need())
      case 'asc':
        return s.query.asc(need())
      case 'ascList':
        return s.query.ascs()
      case 'truck':
        return isCassetteTractorId(need()) ? s.query.cassetteTractors().find((x) => x.id === need()) : s.query.truck(need())
      case 'trucks':
        return s.query.trucks()
      case 'train':
        return s.query.train(need())
      case 'trains':
        return s.query.trains()
      case 'trainsPage':
        return collectTrains(s.query, s.config, at ?? s.now)
      case 'stacker':
        return s.query.stackers().find((x) => x.id === need())
      case 'stackers':
        return s.query.stackers()
      case 'hatch':
        return s.query.hatchPanel(need())
      case 'hatchList':
        return s.query.hatchPanels()
      case 'transferStalls':
        return s.query.transferStalls()
      case 'gateBook':
        return { ...gateBook.read(s.eventLog(), s.query.appointmentBook()), land: s.config.rail ? collectLandWork(s.query, s.config) : null }
      case 'yardBlocks':
        return s.query.yardBlocks()
      case 'yardSlots':
        return s.query.yardSlots(id)
      case 'reservations':
        return s.query.reservations()
      case 'kpis':
        return s.kpiReport()
      case 'kpiSeries':
        return s.kpiSeries()
      case 'kpiHeadline': {
        const series = s.kpiSeries()
        const report = s.kpiReport()
        return { headline: headlineKpis(series, report), highlights: highlightsOf(series, report) }
      }
      case 'dashboard': {
        const data: DashboardData = {
          series: s.kpiSeries(),
          timeline: buildTimeline(s.eventLog(), s.now),
          yard: s.query.yardBlocks().map((b) => ({ id: b.id, fillPct: blockFillPct(b, s.query.yardSlots(b.id)) })),
          landside: s.kpiReport().landside ?? null,
        }
        return data
      }
      case 'craneBoxWait': {
        const [by, name] = need().split(/:(.*)/)
        // the boxes that stand in the yard from the start are put there at 0 s, by no event of their own
        const placedAt = (boxId: string) => s.query.container(boxId).custodyHistory.filter((r) => r.t === 0).pop()?.owner ?? null
        return craneBoxWait(s.eventLog(), Math.min(at ?? s.now, s.now), by === 'event' ? { eventId: Number(name) } : { stsId: name }, placedAt)
      }
      case 'longestWaits':
        return boxWaits(s.eventLog(), s.now).top
      case 'summary':
        return summarizeRun(s)
      case 'invariants':
        return s.invariantReport()
      case 'eventLog':
        return s.eventLog().map(summarizeEvent)
      case 'checkpoints':
        return checkpoints
    }
  }

  return {
    /** Changes only the end-of-request sweep found (test hook; 0 when events name every entity they change). */
    missedByEvents: () => missed,
    /** Serve one request. Callers must not overlap requests (the worker entry serialises them). */
    async handle(req: WorkerRequestMessage): Promise<WorkerReply> {
      delta = emptyDelta()
      const started = performance.now()
      try {
        const result = await serve(req)
        if (!sim) return { rid: req.rid, ok: true, result, delta, info: NO_INFO }
        const s = requireSim()
        sweepAll(s)
        if (delta.events.length > EVENT_SUMMARY_CAP) delta.events = delta.events.slice(-EVENT_SUMMARY_CAP)
        return { rid: req.rid, ok: true, result, delta, info: info(s), workMs: performance.now() - started }
      } catch (err) {
        return { rid: req.rid, ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  }
}
