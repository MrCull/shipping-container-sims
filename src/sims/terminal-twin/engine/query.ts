/**
 * Read-only query surface over SimState, shared by the public Simulation
 * API and by decision-point handlers. Returned objects are live views of
 * engine state: treat them as read-only (copy before keeping them).
 */
import type { Reservation } from './reservations'
import { yardIndexOf } from './yardIndex'
import { parseWagonPlaceId, railLayoutOf, wagonBaseY, type RailLayout } from './railLayout'
import { yardSlotBaseY } from './subsystems/ascStorage'
import type { ScenarioConfig } from '../scenario/types'
import { streamSeedState, type SeededStream } from './rng'
import type {
  Appointment,
  AppointmentBook,
  AscJob,
  AscState,
  ContainerState,
  GroundPositionState,
  LoadOrder,
  WorkPackage,
  ShcJob,
  ShcState,
  SimState,
  StsState,
  TruckState,
  HatchPanelState,
  TransferStallState,
  HoldingPositionState,
  LandCarrierState,
  LandJob,
  CassetteTractorState,
  StackerState,
  TrainState,
  VesselSlotState,
  VesselState,
  DigCounts,
  WtpPadState,
  YardBlockState,
  YardSlotState,
} from './state'

export interface SimQuery {
  now(): number
  /** Current state of every reactor RNG stream drawn from so far (`engine/rng.ts`), by name. */
  rngStreams(): Readonly<Record<string, number>>
  /** First state of RNG stream `name` (`sts:<id>`, `shc:<id>`, `decisions`, `reactor`, `latency`, `landside`) for this run's seed. */
  rngStreamSeedState(name: SeededStream): number
  container(id: string): Readonly<ContainerState>
  containers(): readonly Readonly<ContainerState>[]
  vessel(id: string): Readonly<VesselState>
  vessels(): readonly Readonly<VesselState>[]
  vesselSlot(id: string): Readonly<VesselSlotState>
  /** A vessel's bay-plan slots (all vessels' when no id is given). */
  vesselSlots(vesselId?: string): readonly Readonly<VesselSlotState>[]
  sts(id: string): Readonly<StsState>
  /** All STS cranes in rail order. */
  stsList(): readonly Readonly<StsState>[]
  /** The earliest first move of any STS working `vesselId` (view only, #141), null before any move. */
  vesselFirstMoveS(vesselId: string): number | null
  groundPosition(id: string): Readonly<GroundPositionState>
  shc(id: string): Readonly<ShcState>
  shcs(): readonly Readonly<ShcState>[]
  /** Released jobs not yet delivered (open and claimed). */
  shcJobs(): readonly Readonly<ShcJob>[]
  wtpPad(id: string): Readonly<WtpPadState>
  asc(id: string): Readonly<AscState>
  ascs(): readonly Readonly<AscState>[]
  /** Boxes on WTP pads that are not stacked yet (allocated or waiting for a slot). */
  ascJobs(): readonly Readonly<AscJob>[]
  yardBlock(id: string): Readonly<YardBlockState>
  yardBlocks(): readonly Readonly<YardBlockState>[]
  /** Moves and vessels completed so far: `kpiReport()`'s two counts without building the report, which is dear on a large yard. */
  completed(): { moves: number; vessels: number }
  /** `kpis.yard.digs` (#657): null unless `yard.avoidDigs` is on. */
  digCounts(): Readonly<DigCounts> | null
  /** Stacked boxes (a block's, or all). */
  yardSlots(blockId?: string): readonly Readonly<YardSlotState>[]
  yardSlot(id: string): Readonly<YardSlotState>
  /** Height of the bottom of the box placed in yard slot `slotId` (m, #267): the top of the boxes under it. */
  yardSlotBaseY(slotId: string): number
  /** Current and future conflict-zone reservations. */
  reservations(): readonly Readonly<Reservation>[]
  /** Those of `reservations` made after the one with this id, oldest first. */
  reservationsAfter(id: number): readonly Readonly<Reservation>[]
  /** Work packages (TT-10) in creation order: one crane's, or all. */
  workPackages(stsId?: string): readonly Readonly<WorkPackage>[]
  /** Export boxes in load preparation (released, not yet picked by their crane), in crane then load order. */
  loadOrders(): readonly Readonly<LoadOrder>[]
  /** Trucks in the terminal (queued at the gate to leaving), TT-13. */
  trucks(): readonly Readonly<TruckState>[]
  truck(id: string): Readonly<TruckState>
  /** Hatch panels (TT-R09; empty with hatch covers off): one vessel's, or all, in id order. */
  hatchPanels(vesselId?: string): readonly Readonly<HatchPanelState>[]
  hatchPanel(id: string): Readonly<HatchPanelState>
  /** Transfer stalls with the truck that holds each (empty when the landside is off). */
  transferStalls(): readonly Readonly<TransferStallState>[]
  /** Land-side shuttle carriers (#577; empty where trucks are served at the block ends). */
  landCarriers(): readonly Readonly<LandCarrierState>[]
  landCarrier(id: string): Readonly<LandCarrierState>
  /** Boxes the land-side carriers have to move or are moving, in the order they came up. */
  landJobs(): readonly Readonly<LandJob>[]
  /** Trains of the coming days with their boxes, in order of arrival (#564; empty without `config.rail`). */
  trains(): readonly Readonly<TrainState>[]
  train(id: string): Readonly<TrainState>
  /** Height of the underside of the box on a wagon place (m): the wagon's floor, or the box under it. */
  wagonBaseY(placeId: string): number
  /** The tractors that move cassettes (#602); empty without. */
  cassetteTractors(): readonly Readonly<CassetteTractorState>[]
  /** The reach stackers beside the track, or the rail gantries over it. */
  stackers(): readonly Readonly<StackerState>[]
  /** Holding positions with the truck that holds each (empty without `config.landside.holding`), TT-R16. */
  holdingPositions(): readonly Readonly<HoldingPositionState>[]
  /** Trucks waiting at the gate, head of the queue first. */
  gateQueue(): readonly string[]
  /** Booked truck appointments, in arrival order (empty without `config.landside.appointments`), TT-R15. */
  appointments(): readonly Readonly<Appointment>[]
  /** The booking plan with its slot length, cap and refusals (undefined without `config.landside.appointments`). */
  appointmentBook(): Readonly<AppointmentBook> | undefined
}

function get<T>(record: Record<string, T>, id: string, what: string): T {
  const value = record[id]
  if (value === undefined) throw new Error(`Unknown ${what}: ${id}`)
  return value
}

export function createQuery(getState: () => SimState, config: ScenarioConfig): SimQuery {
  return {
    now: () => getState().now,
    rngStreams: () => getState().rng.streams,
    rngStreamSeedState: (name) => streamSeedState(getState().rng.seed, name),
    container: (id) => get(getState().containers, id, 'container'),
    containers: () => Object.values(getState().containers),
    vessel: (id) => get(getState().vessels, id, 'vessel'),
    vessels: () => Object.values(getState().vessels),
    vesselSlot: (id) => get(getState().vesselSlots, id, 'vessel slot'),
    vesselSlots: (vesselId) => {
      const all = Object.values(getState().vesselSlots)
      return vesselId === undefined ? all : all.filter((s) => s.vesselId === vesselId)
    },
    sts: (id) => get(getState().sts, id, 'STS'),
    stsList: () => Object.values(getState().sts).sort((a, b) => a.railIndex - b.railIndex),
    vesselFirstMoveS: (vesselId) => {
      const st = getState()
      const berthed = st.vessels[vesselId]?.berthedAt ?? null
      let first: number | null = null
      for (const p of Object.values(st.workPackages)) {
        if (p.vesselId !== vesselId) continue
        let t = st.kpis.perSts[p.stsId]?.firstMoveStartS ?? null
        // a crane that served an earlier vessel has an earlier first move: then this vessel's own start is its package start
        if (t !== null && berthed !== null && t < berthed) t = p.startedAt
        if (t !== null && (first === null || t < first)) first = t
      }
      return first
    },
    groundPosition: (id) => get(getState().groundPositions, id, 'ground position'),
    shc: (id) => get(getState().shcs, id, 'SHC'),
    shcs: () => Object.values(getState().shcs),
    shcJobs: () => Object.values(getState().shcJobs),
    wtpPad: (id) => get(getState().wtpPads, id, 'WTP pad'),
    asc: (id) => get(getState().ascs, id, 'ASC'),
    ascs: () => Object.values(getState().ascs),
    ascJobs: () => Object.values(getState().ascJobs),
    yardBlock: (id) => get(getState().yardBlocks, id, 'yard block'),
    yardBlocks: () => Object.values(getState().yardBlocks),
    digCounts: () => getState().kpis.yard?.digs ?? null,
    completed: () => ({ moves: getState().kpis.movesCompleted, vessels: getState().kpis.vesselsCompleted }),
    yardSlots: (blockId) => (blockId === undefined ? Object.values(getState().yardSlots) : [...(yardIndexOf(getState()).byBlock.get(blockId) ?? [])]),
    yardSlot: (id) => get(getState().yardSlots, id, 'yard slot'),
    yardSlotBaseY: (slotId) => {
      const state = getState()
      return yardSlotBaseY(state, slotId, get(state.yardSlots, slotId, 'yard slot').span)
    },
    reservationsAfter: (id) => {
      // ids only grow along the list
      const { reservations, now } = getState()
      let first = reservations.length
      while (first > 0 && reservations[first - 1].id > id) first--
      return reservations.slice(first).filter((r) => r.to > now)
    },
    reservations: () => getState().reservations.filter((r) => r.to > getState().now),
    workPackages: (stsId) => {
      const all = Object.values(getState().workPackages)
      return stsId === undefined ? all : all.filter((p) => p.stsId === stsId)
    },
    trucks: () => Object.values(getState().trucks),
    truck: (id) => get(getState().trucks, id, 'truck'),
    hatchPanels: (vesselId) => {
      const all = Object.values(getState().hatchPanels)
      return vesselId === undefined ? all : all.filter((p) => p.vesselId === vesselId)
    },
    hatchPanel: (id) => get(getState().hatchPanels, id, 'hatch panel'),
    transferStalls: () => Object.values(getState().landside?.stalls ?? {}),
    landCarriers: () => Object.values(getState().landside?.gateArea?.carriers ?? {}),
    landCarrier: (id) => get(getState().landside?.gateArea?.carriers ?? {}, id, 'land-side carrier'),
    trains: () => Object.values(getState().rail?.trains ?? {}),
    train: (id) => get(getState().rail?.trains ?? {}, id, 'train'),
    wagonBaseY: (placeId) => {
      const state = getState()
      return wagonBaseY(railLayoutOf(config) as RailLayout, state.rail!.trains[parseWagonPlaceId(placeId).trainId].wagonBoxes, placeId, (id) => state.containers[id].size)
    },
    cassetteTractors: () => Object.values(getState().rail?.tractors ?? {}),
    stackers: () => Object.values(getState().rail?.stackers ?? {}),
    landJobs: () => Object.values(getState().landside?.gateArea?.jobs ?? {}),
    holdingPositions: () => Object.values(getState().landside?.holding ?? {}),
    gateQueue: () => getState().landside?.queue ?? [],
    appointments: () => getState().landside?.appointments?.list ?? [],
    appointmentBook: () => getState().landside?.appointments,
    loadOrders: () => Object.values(getState().loadOrders).sort((a, b) => (a.stsId < b.stsId ? -1 : a.stsId > b.stsId ? 1 : a.seq - b.seq)),
  }
}
