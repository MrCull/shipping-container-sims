/**
 * KPI report: a plain, rounded (3 dp) summary derived from SimState. Later
 * tickets (TT-07) add time series, hourly/shift buckets and more groups.
 */
import { yardIndexOf } from './yardIndex'
import { blockCells } from './yardLayout'
import type { TransitDirection } from '../scenario/types'
import { zeroStateS, type ShcOperationalState } from './shcStates'
import { dwellS, isTerminalCustody } from './transit'
import { lashingReport, type LashingKpiReport } from './lashing'
import { attendanceOfBook, type AttendanceCounts } from './appointments'
import type { AppointmentBook, DigCounts, LandsideKpiCounters, LandsideState, SimState, VesselLoadStowage } from './state'

/** Per-decision-point (TOS handler) KPIs. Latencies are per resolved decision. */
export interface HandlerKpiReport {
  /** "strategy:<name>" or "custom". */
  handler: string
  calls: number
  resolved: number
  /** Answered by the handler. */
  ok: number
  /** Answered by the fallback strategy after a timeout or error. */
  fallbacks: number
  timeouts: number
  errors: number
  /** Async replies that arrived after their timeout (discarded). */
  lateReplies: number
  /** Pending backlog now, and its peak. */
  pending: number
  maxPending: number
  simLatencyS: { mean: number; max: number }
  /** Injected latency plus measured time of async handlers (sync handlers count as 0). */
  wallLatencyMs: { mean: number; max: number }
  /** Equipment idle time caused by waiting on this decision point (equipment × s). */
  equipmentIdleS: number
}

export interface KpiReport {
  /** Sim time of the measured period (after a warm-up, counted from its end). */
  simTimeS: number
  /** Warm-up start (TT-14): its length and whether it is over; absent for other starts. */
  warmUp?: { durationS: number; ended: boolean }
  eventsProcessed: number
  movesCompleted: number
  vesselsCompleted: number
  sts: Record<
    string,
    { moves: number; cycles: number; twinLifts: number; grossMovesPerHour: number | null; railWaitS: number }
  >
  vessels: Record<
    string,
    {
      sizeClass: string
      arrivedAtS: number | null
      /** Arrival → berth allocation. */
      anchorageWaitS: number | null
      berthX: number | null
      berthedAtS: number | null
      departedAtS: number | null
      /** All fast → departure. */
      turnaroundS: number | null
      /** STS cranes that worked the vessel. */
      sts: string[]
    }
  >
  /** Berth congestion: anchorage waits over vessels that have been allocated a berth. */
  quay: {
    vesselsWaited: number
    anchorageWaitS: { total: number; mean: number; max: number }
    /** Berth occupancy: departed minus berthed, summed over the vessels that departed (`vessels` of them). */
    berthTimeS: { total: number; vessels: number }
  }
  /** TOS handler KPIs per decision point (decision points never called are omitted). */
  handlers: Record<string, HandlerKpiReport>
  /** Horizontal transport (only when SHCs are configured). */
  horizontal?: HorizontalKpiReport
  /** Yard blocks and ASCs (only when blocks are configured with SHCs). */
  yard?: YardKpiReport
  /** Work packages (only when some were released). */
  workPackages?: WorkPackageKpiReport
  /** Broken ordering preferences (only when the ordering is `pod-weight`, the default). */
  ordering?: OrderingKpiReport
  /** Load stowage grouping (spec #425; only once a vessel's work packages were made). */
  loadStowage?: LoadStowageKpiReport
  /** Hatch cover moves of the STS cranes (only when a hatch move has started). */
  hatch?: HatchKpiReport
  /** Lashing teams (#661; only with `hatch.lashingTeams`, once a panel needed one). */
  lashing?: LashingKpiReport
  /** Trucks and the gate (only when the landside is on). */
  landside?: LandsideKpiReport
  /** Trains that have come (only with `config.rail`, #564). */
  rail?: RailKpiReport
  /** Dwell on the terminal by transit direction (spec #106); directions with no box that has arrived are omitted. */
  dwell?: Partial<Record<TransitDirection, DwellKpi>>
}

/** Time on the terminal of the boxes of one direction: arrival to departure, or to now for a box still here. */
export interface DwellKpi {
  /** Boxes that have arrived on the terminal. */
  count: number
  /** Of those, boxes that have left it. */
  departed: number
  meanS: number
  maxS: number
}

export interface LandsideKpiReport {
  /** Trucks that completed gate processing / left through an outbound lane. */
  trucksIn: number
  trucksOut: number
  /** Trucks in the terminal now, and queued at the gate now / at most. */
  trucksInside: number
  gateQueue: number
  gateQueueMax: number
  /** Truck turn time: gate-in to gate-out (s), over the trucks that left. */
  turnTimeS: { mean: number; max: number }
  /** Gate queue wait: arrival to lane assignment (s), over the trucks that got a lane. */
  gateWaitS: { mean: number; max: number }
  /** Kiosk processing at the in gate (s), over the trucks that got through. */
  gateProcessingS: { mean: number; max: number }
  /**
   * Internal drive time (s) over the trucks that left: the inbound drive from the kiosk to the stall (through the holding
   * position when there was one). Standing time (holding, at the stall) and the way out are not in it.
   */
  internalDriveS: { mean: number; max: number }
  /** Total truck turnaround: arrival at the gate to gate-out (s), so it includes the wait outside and in holding. */
  totalTurnaroundS: { mean: number; max: number }
  /** Road use: trucks driving on the internal roads (inbound legs and the way out), time-weighted mean over the run and peak. */
  road: { meanTrucks: number; maxTrucks: number }
  /** Stall allocation wait: gate-in to stall assigned (s). */
  stallAllocWaitS: { mean: number; max: number }
  /** Transfer-stall wait: standing at the stall until the ASC starts on the truck (s). */
  stallWaitS: { mean: number; max: number }
  /** Time at the stall from arrival to the interchange being done, mean (s). */
  serviceS: number
  /** Arrivals by transaction kind. */
  transactions: Record<string, number>
  boxesDropped: number
  boxesPicked: number
  /** Arrivals that could not get the drawn transaction and came to drop an empty. */
  fallbacks: number
  /** Per shuttle carrier that serves the trucks beside the gate (only with `config.landside.handover`, #577). `busyPct`: share of the run on a job. */
  carriers?: Record<string, { jobs: number; emptyDistanceM: number; loadedDistanceM: number; reservationWaitS: number; busyPct: number }>
  /** Appointment system (only with `config.landside.appointments`, TT-R15). */
  appointments?: {
    windowS: number
    capPerWindow: number
    windows: number
    booked: number
    /** Bookings refused because their window was full. */
    rejected: number
    /** Bookings that got another window because the one asked for was full (`moveWithinS`); absent when none did. */
    moved?: number
    /** Bookings whose first job could not be done at that time and was swapped for one that can (#525). */
    swapped: number
    maxBookedPerWindow: number
    /** Booked trucks that passed the gate after the end of their window (TT-R18). */
    delayed: number
    /** How the drivers kept their bookings, over the whole run whatever was measured; only where they stray from them (#658). */
    attendance?: AttendanceCounts
  }
  /** Stall admission and holding (only with `config.landside.holding`, TT-R16). */
  holding?: {
    positions: number
    admittedToStall: number
    admittedToHolding: number
    /** Trucks that waited outside the gate because no stall and no holding position was free. */
    heldOutside: number
    /** Holding positions in use now, and at most. */
    inUse: number
    maxInUse: number
    /** Standing in a holding position until its stall is assigned (s). */
    waitS: { mean: number; max: number }
    /** Occupied position-seconds (reserved until the truck drives out) over positions x run time, in % (TT-R18). */
    utilisationPct: number
  }
}

export interface HatchKpiReport {
  /** Hatch moves: panels lifted off and put back. */
  moves: number
  removes: number
  replaces: number
  /** STS time spent on hatch moves, start of a move to the panel set down (s). */
  stsTimeS: number
  /** Crane idle time waiting for a lashing release or a securing (s). */
  waitS: number
  /** Per STS: hatch moves, their time and waiting. */
  sts: Record<string, { moves: number; timeS: number; waitS: number }>
}

export interface OrderingKpiReport {
  discharge: {
    /** Boxes in the discharge packages built. */
    boxes: number
    /** Yard-group changes beyond one run per group (0 = each group came off in one run). */
    groupSplits: number
  }
  load: {
    /** Booked boxes in the load packages built. */
    boxes: number
    /** Boxes with a later POD than the box under them. */
    podOnEarlier: number
    /** Boxes in a heavier weight class than the box under them. */
    heavyOnLight: number
  }
}

/** How well the load plans are grouped by profile (POD, laden or empty, size: `scenario/loadProfile.ts`). */
export interface LoadStowageKpiReport {
  /** Load packages made. */
  loadPackages: number
  /** Mean distinct profiles per load package (1 = every package holds one profile; an empties package counts 1). */
  meanProfilesPerPackage: number
  /** Load bookings (booked boxes and empties requirements) of the vessels whose packages were made. */
  loadBoxes: number
  /** Of those, the ones booked into a cell a discharge box leaves (counted per cell, any shape), and their share in %. */
  freedCellBoxes: number
  freedCellPct: number
  /** Per vessel: arrival fill, cells holding a ROB or discharge box as a share of the class's cells (%). */
  vessels: Record<string, VesselLoadStowage & { arrivalFillPct: number }>
}

export interface WorkPackageKpiReport {
  released: number
  started: number
  completed: number
  /** Time from release to the start of work: the look-ahead the yard had (s). */
  leadTimeMeanS: number
  leadTimeMaxS: number
  /** Export boxes loaded. */
  boxesLoaded: number
}

export interface YardKpiReport {
  /** Boxes the ASCs have stacked. */
  boxesStacked: number
  /** Boxes on WTP pads or in ASC hands (not stacked yet). */
  boxesInTransit: number
  /** yardAllocation replies with no slot (block full). */
  allocationFailures: number
  /**
   * Grouped decking only (absent for other strategies): how often a grouping preference was broken. `mixedStack`:
   * a box stacked on another group's box; `orderBroken`: on its own group in the wrong order (later departure above
   * earlier, heavier export above lighter); `mixedBay`: a new stack in a bay of other groups only.
   */
  grouping?: { placements: number; mixedStack: number; orderBroken: number; mixedBay: number }
  digs?: DigCounts
  /**
   * Rehandles (blocker moves, TT-12) against productive ASC moves (stack + retrieve);
   * `perProductiveMove` is null until a productive move is done.
   */
  rehandles: { total: number; productiveMoves: number; perProductiveMove: number | null; failures: number }
  /** Per block: stacked boxes, slots in use (20 ft cells), the highest stack and its rehandle ratio. */
  blocks: Record<
    string,
    {
      boxes: number
      cells: number
      capacityCells: number
      maxHeight: number
      rehandles: number
      productiveMoves: number
      rehandlesPerProductiveMove: number | null
    }
  >
  ascs: Record<
    string,
    {
      jobs: number
      gantryM: number
      trolleyM: number
      hoistM: number
      padWaitS: number
      /** Twin-ASC blocks only: seconds jobs waited for the other ASC's rail segments. */
      railWaitS?: number
      /** Twin-ASC blocks only: seconds on cycles and yield moves. */
      busyS?: number
      /** Twin-ASC blocks only: times this ASC stepped aside. */
      yields?: number
    }
  >
}

export interface HorizontalKpiReport {
  /** Boxes SHCs delivered to WTP pads. */
  boxesToWtp: number
  shcs: Record<
    string,
    {
      jobs: number
      emptyDistanceM: number
      loadedDistanceM: number
      reservationWaitS: number
      /** Seconds in each operational state over the measured run (TT-R11; from the KPI collector). */
      stateS: Record<ShcOperationalState, number>
      /** Custody changes at buffers: one per box picked up and one per box put down (TT-R11). */
      handovers: number
      /** Trips that carried two 20 ft boxes at once (twin carry); absent = none. */
      twinCarries?: number
      /** Drives back to the parking spot (TT-R12): fewer when SHCs chain jobs instead of parking. */
      parkingReturns: number
      /** Arrivals at a queue spot (TT-R12). */
      queueArrivals: number
    }
  >
  /** STS seconds spent waiting for a free ground position (SHCs too slow). */
  stsGroundPositionWaitS: Record<string, number>
  /** STS seconds a gantry move waited for SHCs crossing its path. */
  stsStraddleWaitS: Record<string, number>
}

export interface RailKpiReport {
  /** Trains that are ready to leave or have left, and those of them that were ready by their deadline. */
  trainsReady: number
  trainsInTime: number
  boxesIn: number
  boxesOut: number
  /** Boxes that missed the train they were booked on. */
  missed: number
  /** Share of the boxes that came or went by land that did so by train (%); null before the first. */
  landSharePct: number | null
  trains: Record<string, { boxesIn: number; boxesOut: number; missed: number; /** Work began, last lift done (sim s). */ workStartedS: number | null; workDoneS: number | null; readyS: number | null; /** Ready before its deadline by this much; negative = late (s). */ spareS: number | null }>
}

const r3 = (n: number) => Math.round(n * 1000) / 1000


/** Trucks that have been given an inbound lane (arrived minus those still queued). */
const gateServed = (state: SimState): number => {
  const k = state.kpis.landside
  if (!k) return 0
  return Object.values(k.transactions).reduce((a, b) => a + b, 0) - (state.landside?.queue.length ?? 0)
}

function railReport(state: SimState): RailKpiReport | undefined {
  if (!state.rail) return undefined
  // trains worked before the measured period do not count
  const from = state.warmUp?.ended ? state.warmUp.durationS : 0
  const come = Object.values(state.rail.trains).filter((t) => t.arrivedAt !== null && t.arrivedAt >= from)
  const trains = Object.fromEntries(
    come.map((t) => {
      const boxes = Object.values(t.boxes)
      return [
        t.id,
        {
          boxesIn: boxes.filter((b) => b.way === 'in' && b.stage !== 'aboard' && b.stage !== 'lifting').length,
          boxesOut: boxes.filter((b) => b.way === 'out' && b.stage === 'aboard').length,
          missed: t.missed.length,
          workStartedS: t.workStartedAt,
          workDoneS: t.workDoneAt,
          readyS: t.readyAt,
          spareS: t.readyAt === null ? null : r3(t.deadlineS - t.readyAt),
        },
      ]
    }),
  )
  const all = Object.values(trains)
  const sum = (key: 'boxesIn' | 'boxesOut' | 'missed'): number => all.reduce((n, t) => n + t[key], 0)
  const byTrain = sum('boxesIn') + sum('boxesOut')
  const byTruck = (state.kpis.landside?.boxesDropped ?? 0) + (state.kpis.landside?.boxesPicked ?? 0)
  return {
    trainsReady: all.filter((t) => t.spareS !== null).length,
    trainsInTime: all.filter((t) => t.spareS !== null && t.spareS >= 0).length,
    boxesIn: sum('boxesIn'),
    boxesOut: sum('boxesOut'),
    missed: sum('missed'),
    landSharePct: byTrain + byTruck > 0 ? r3((100 * byTrain) / (byTrain + byTruck)) : null,
    trains,
  }
}

/** Trucks that have been given a stall (through the gate minus those still waiting for one). */
function appointmentReport(book: AppointmentBook, k: LandsideKpiCounters, nowS: number): NonNullable<LandsideKpiReport['appointments']> {
  const moved = book.list.filter((a) => a.askedWindow !== undefined).length
  const attendance = attendanceOfBook(book, nowS)
  const perWindow = new Map<number, number>()
  for (const a of book.list) perWindow.set(a.windowIndex, (perWindow.get(a.windowIndex) ?? 0) + 1)
  return {
    windowS: book.windowS,
    capPerWindow: book.capPerWindow,
    windows: book.windows,
    booked: book.list.length,
    rejected: book.rejected,
    ...(moved > 0 ? { moved } : {}),
    swapped: book.list.filter((a) => a.askedFor !== undefined).length,
    maxBookedPerWindow: Math.max(0, ...perWindow.values()),
    delayed: k.appointmentsDelayed,
    ...(attendance ? { attendance } : {}),
  }
}

function holdingReport(ls: LandsideState, k: LandsideKpiCounters, now: number, measuredS: number): NonNullable<LandsideKpiReport['holding']> {
  const positions = Object.values(ls.holding)
  return {
    positions: positions.length,
    admittedToStall: k.admittedToStall,
    admittedToHolding: k.admittedToHolding,
    heldOutside: k.heldOutside,
    inUse: positions.filter((h) => h.truckId !== null).length,
    maxInUse: k.holdingMax,
    waitS: { mean: k.holdingWaitCount > 0 ? r3(k.holdingWaitSumS / k.holdingWaitCount) : 0, max: r3(k.holdingWaitMaxS) },
    utilisationPct: measuredS > 0 ? r3((100 * (k.holdBusyS + positions.filter((h) => h.truckId !== null).length * (now - k.holdLastT))) / (positions.length * measuredS)) : 0,
  }
}

const stallsAssigned = (state: SimState): number => (state.kpis.landside?.trucksIn ?? 0) - (state.landside?.stallWaiting ?? []).filter((id) => !state.trucks[id].tractor).length

function dwellReport(state: SimState): KpiReport['dwell'] {
  const sums: Partial<Record<TransitDirection, { count: number; departed: number; sumS: number; maxS: number }>> = {}
  for (const box of Object.values(state.containers)) {
    if (!box.props) continue // a snapshot from before the properties
    const d = dwellS(box, state.now)
    if (d === null) continue
    const k = (sums[box.props.direction] ??= { count: 0, departed: 0, sumS: 0, maxS: 0 })
    k.count++
    if (!isTerminalCustody(box.custody)) k.departed++
    k.sumS += d
    k.maxS = Math.max(k.maxS, d)
  }
  const out: NonNullable<KpiReport['dwell']> = {}
  for (const dir of ['IMPORT', 'EXPORT', 'TRANSSHIPMENT', 'STORAGE'] as const) {
    const k = sums[dir]
    if (k) out[dir] = { count: k.count, departed: k.departed, meanS: r3(k.sumS / k.count), maxS: r3(k.maxS) }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export function buildKpiReport(state: SimState, eventsProcessed: number): KpiReport {
  const sts: KpiReport['sts'] = {}
  for (const [id, k] of Object.entries(state.kpis.perSts)) {
    const span = k.firstMoveStartS !== null && k.lastMoveEndS !== null ? k.lastMoveEndS - k.firstMoveStartS : 0
    sts[id] = {
      moves: k.moves,
      cycles: k.cycles,
      twinLifts: k.twinLifts,
      grossMovesPerHour: span > 0 ? r3((k.moves * 3600) / span) : null,
      railWaitS: r3(k.railWaitS),
    }
  }
  const vessels: KpiReport['vessels'] = {}
  const n3 = (x: number | null) => (x === null ? null : r3(x))
  const waits: number[] = []
  for (const v of Object.values(state.vessels)) {
    if (v.anchorageWaitS !== null) waits.push(v.anchorageWaitS)
    vessels[v.id] = {
      sizeClass: v.sizeClass,
      arrivedAtS: n3(v.arrivedAt),
      anchorageWaitS: n3(v.anchorageWaitS),
      berthX: n3(v.berthX),
      berthedAtS: n3(v.berthedAt),
      departedAtS: n3(v.departedAt),
      turnaroundS: v.berthedAt !== null && v.departedAt !== null ? r3(v.departedAt - v.berthedAt) : null,
      sts: [...v.stsHistory],
    }
  }
  const totalWait = waits.reduce((a, b) => a + b, 0)
  const berthed = Object.values(state.vessels).filter((v) => v.berthedAt !== null && v.departedAt !== null)
  const quay: KpiReport['quay'] = {
    vesselsWaited: waits.filter((w) => w > 0).length,
    anchorageWaitS: {
      total: r3(totalWait),
      mean: waits.length ? r3(totalWait / waits.length) : 0,
      max: waits.length ? r3(Math.max(...waits)) : 0,
    },
    berthTimeS: { total: r3(berthed.reduce((a, v) => a + v.departedAt! - v.berthedAt!, 0)), vessels: berthed.length },
  }
  const handlers: KpiReport['handlers'] = {}
  const pending = Object.values(state.decisions.pending)
  for (const [dp, k] of Object.entries(state.decisions.kpis)) {
    if (k.calls === 0) continue
    const mean = (total: number) => (k.resolved > 0 ? r3(total / k.resolved) : 0)
    handlers[dp] = {
      handler: k.handler,
      calls: k.calls,
      resolved: k.resolved,
      ok: k.ok,
      fallbacks: k.fallbacks,
      timeouts: k.timeouts,
      errors: k.errors,
      lateReplies: k.lateReplies,
      pending: pending.filter((p) => p.decisionPoint === dp).length,
      maxPending: k.maxPending,
      simLatencyS: { mean: mean(k.simLatencyTotalS), max: r3(k.simLatencyMaxS) },
      wallLatencyMs: { mean: mean(k.wallLatencyTotalMs), max: r3(k.wallLatencyMaxMs) },
      equipmentIdleS: r3(k.equipmentIdleS),
    }
  }
  const h = state.kpis.horizontal
  const horizontal: HorizontalKpiReport | undefined = h && {
    boxesToWtp: h.boxesToWtp,
    shcs: Object.fromEntries(
      Object.entries(h.perShc).map(([id, k]) => [
        id,
        {
          jobs: k.jobs,
          emptyDistanceM: r3(k.emptyDistanceM),
          loadedDistanceM: r3(k.loadedDistanceM),
          reservationWaitS: r3(k.reservationWaitS),
          stateS: zeroStateS(),
          handovers: 0,
          parkingReturns: k.parkingReturns,
          queueArrivals: k.queueArrivals,
          ...(k.twinCarries ? { twinCarries: k.twinCarries } : {}),
        },
      ]),
    ),
    stsGroundPositionWaitS: Object.fromEntries(Object.entries(h.stsGroundPositionWaitS).map(([id, s]) => [id, r3(s)])),
    stsStraddleWaitS: Object.fromEntries(Object.entries(h.stsStraddleWaitS).map(([id, s]) => [id, r3(s)])),
  }
  const y = state.kpis.yard
  const yard: YardKpiReport | undefined = y && {
    boxesStacked: y.boxesStacked,
    boxesInTransit: Object.values(state.ascJobs).filter((j) => j.kind !== 'rehandle' && j.truckId === undefined).length,
    allocationFailures: y.allocationFailures,
    ...(y.grouping ? { grouping: { ...y.grouping } } : {}),
    ...(y.digs ? { digs: { ...y.digs } } : {}),
    rehandles: {
      total: y.rehandles,
      productiveMoves: y.productiveMoves,
      perProductiveMove: y.productiveMoves > 0 ? r3(y.rehandles / y.productiveMoves) : null,
      failures: y.rehandleFailures,
    },
    blocks: Object.fromEntries(
      Object.values(state.yardBlocks).map((b) => {
        const slots = yardIndexOf(state).byBlock.get(b.id) ?? []
        return [
          b.id,
          {
            boxes: slots.length,
            cells: slots.reduce((n, s) => n + s.span, 0),
            capacityCells: blockCells(b),
            maxHeight: slots.reduce((m, s) => Math.max(m, s.tier), 0),
            rehandles: y.perBlock[b.id].rehandles,
            productiveMoves: y.perBlock[b.id].productiveMoves,
            rehandlesPerProductiveMove:
              y.perBlock[b.id].productiveMoves > 0 ? r3(y.perBlock[b.id].rehandles / y.perBlock[b.id].productiveMoves) : null,
          },
        ]
      }),
    ),
    ascs: Object.fromEntries(
      Object.entries(y.perAsc).map(([id, k]) => [
        id,
        {
          jobs: k.jobs,
          gantryM: r3(k.gantryM),
          trolleyM: r3(k.trolleyM),
          hoistM: r3(k.hoistM),
          padWaitS: r3(k.padWaitS),
          ...(k.railWaitS !== undefined ? { railWaitS: r3(k.railWaitS), busyS: r3(k.busyS ?? 0), yields: k.yields ?? 0 } : {}),
        },
      ]),
    ),
  }
  const ls = state.kpis.landside
  // the road and holding means are over the measured period (after any warm-up)
  const measuredS = state.now - (state.warmUp?.ended ? state.warmUp.durationS : 0)
  const landside: LandsideKpiReport | undefined = ls && {
    trucksIn: ls.trucksIn,
    trucksOut: ls.trucksOut,
    trucksInside: Object.values(state.trucks).filter((t) => !t.tractor).length,
    gateQueue: state.landside?.queue.length ?? 0,
    gateQueueMax: ls.gateQueueMax,
    turnTimeS: { mean: ls.trucksOut > 0 ? r3(ls.turnSumS / ls.trucksOut) : 0, max: r3(ls.turnMaxS) },
    gateWaitS: { mean: gateServed(state) > 0 ? r3(ls.gateWaitSumS / gateServed(state)) : 0, max: r3(ls.gateWaitMaxS) },
    stallAllocWaitS: { mean: ls.trucksIn > 0 ? r3(ls.stallAllocWaitSumS / Math.max(1, stallsAssigned(state))) : 0, max: r3(ls.stallAllocWaitMaxS) },
    stallWaitS: { mean: ls.stallWaitCount > 0 ? r3(ls.stallWaitSumS / ls.stallWaitCount) : 0, max: r3(ls.stallWaitMaxS) },
    gateProcessingS: { mean: ls.trucksIn > 0 ? r3(ls.gateProcSumS / ls.trucksIn) : 0, max: r3(ls.gateProcMaxS) },
    internalDriveS: { mean: ls.trucksOut > 0 ? r3(ls.driveSumS / ls.trucksOut) : 0, max: r3(ls.driveMaxS) },
    totalTurnaroundS: { mean: ls.trucksOut > 0 ? r3(ls.totalTurnSumS / ls.trucksOut) : 0, max: r3(ls.totalTurnMaxS) },
    road: {
      meanTrucks: measuredS > 0 ? r3((ls.roadBusyS + ls.roadNow * (state.now - ls.roadLastT)) / measuredS) : 0,
      maxTrucks: ls.roadMax,
    },
    serviceS: ls.trucksOut > 0 ? r3(ls.serviceSumS / ls.trucksOut) : 0,
    transactions: { ...ls.transactions },
    boxesDropped: ls.boxesDropped,
    boxesPicked: ls.boxesPicked,
    fallbacks: ls.fallbacks,
    ...(ls.carriers
      ? {
          carriers: Object.fromEntries(
            Object.entries(ls.carriers).map(([id, k]) => [
              id,
              {
                jobs: k.jobs,
                emptyDistanceM: r3(k.emptyDistanceM),
                loadedDistanceM: r3(k.loadedDistanceM),
                reservationWaitS: r3(k.reservationWaitS),
                busyPct: measuredS > 0 ? r3((100 * k.busyS) / measuredS) : 0,
              },
            ]),
          ),
        }
      : {}),
    ...(state.landside?.appointments ? { appointments: appointmentReport(state.landside.appointments, ls, state.now) } : {}),
    ...(state.landside && Object.keys(state.landside.holding).length > 0 ? { holding: holdingReport(state.landside, ls, state.now, measuredS) } : {}),
  }
  const dwell = dwellReport(state)
  const lashing = lashingReport(state)
  const rail = railReport(state)
  return {
    simTimeS: r3(state.now - (state.warmUp?.ended ? state.warmUp.durationS : 0)),
    ...(state.warmUp ? { warmUp: { durationS: state.warmUp.durationS, ended: state.warmUp.ended } } : {}),
    eventsProcessed,
    movesCompleted: state.kpis.movesCompleted,
    vesselsCompleted: state.kpis.vesselsCompleted,
    sts,
    vessels,
    quay,
    handlers,
    ...(horizontal ? { horizontal } : {}),
    ...(yard ? { yard } : {}),
    ...(landside ? { landside } : {}),
    ...(rail ? { rail } : {}),
    ...(dwell ? { dwell } : {}),
    ...(state.kpis.hatch
      ? {
          hatch: {
            moves: state.kpis.hatch.removes + state.kpis.hatch.replaces,
            removes: state.kpis.hatch.removes,
            replaces: state.kpis.hatch.replaces,
            stsTimeS: r3(state.kpis.hatch.stsTimeS),
            waitS: r3(state.kpis.hatch.waitS),
            sts: Object.fromEntries(
              Object.entries(state.kpis.hatch.perSts).map(([id, k]) => [id, { moves: k.moves, timeS: r3(k.timeS), waitS: r3(k.waitS) }]),
            ),
          },
        }
      : {}),
    ...(lashing ? { lashing } : {}),
    ...(state.kpis.workPackages.released > 0
      ? {
          workPackages: {
            released: state.kpis.workPackages.released,
            started: state.kpis.workPackages.started,
            completed: state.kpis.workPackages.completed,
            leadTimeMeanS: r3(state.kpis.workPackages.started > 0 ? state.kpis.workPackages.leadTimeSumS / state.kpis.workPackages.started : 0),
            leadTimeMaxS: r3(state.kpis.workPackages.leadTimeMaxS),
            boxesLoaded: state.kpis.workPackages.boxesLoaded,
          },
        }
      : {}),
    ...(state.kpis.ordering ? { ordering: structuredClone(state.kpis.ordering) } : {}),
    ...(state.kpis.loadStowage ? { loadStowage: loadStowageReport(state.kpis.loadStowage) } : {}),
  }
}

function loadStowageReport(k: NonNullable<SimState['kpis']['loadStowage']>): LoadStowageKpiReport {
  const pct = (part: number, whole: number) => (whole > 0 ? r3((100 * part) / whole) : 0)
  return {
    loadPackages: k.loadPackages,
    meanProfilesPerPackage: k.loadPackages > 0 ? r3(k.profileSum / k.loadPackages) : 0,
    loadBoxes: k.loadBoxes,
    freedCellBoxes: k.freedCellBoxes,
    freedCellPct: pct(k.freedCellBoxes, k.loadBoxes),
    vessels: Object.fromEntries(
      Object.entries(k.vessels).map(([id, v]) => [
        id,
        { arrivalFillPct: pct(v.filledCells, v.cells), filledCells: v.filledCells, cells: v.cells, loadBoxes: v.loadBoxes, freedCellBoxes: v.freedCellBoxes },
      ]),
    ),
  }
}
