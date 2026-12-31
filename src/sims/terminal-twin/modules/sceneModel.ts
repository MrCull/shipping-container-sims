/**
 * Scene model: the renderer's view of the run, built from worker Deltas.
 * Pure TS (no Three.js). It keeps per-entity timelines (motion segments per
 * crane axis, custody per container, status per vessel/STS) so any display
 * time at or before the engine horizon can be drawn exactly, that is what
 * keeps animation smooth at any speed.
 *
 * Scene conventions: 1 unit = 1 m, Y up, quay edge at Z = 0, sea at -Z,
 * yard at +Z, X along the quay.
 */
import {
  ascIdOf,
  ascStartZ,
  blockSpecs,
  bayZ,
  facesQuay,
  boxSpan,
  buildLaneGraph,
  hasLandside,
  hatchEnabled,
  landsideGraphOf,
  laydownCentreZ,
  laydownTopY,
  blockPadPlace,
  landCarrierGraphOf,
  type LandCarrierGraph,
  parseYardSlotId,
  boomAngleAt,
  positionAt,
  stsBoom,
  railEndZ,
  railSegmentIds,
  railSegmentSpan,
  railStartZ,
  prefillOf,
  type PrefillImport,
  rowX,
  slotZ,
  yardBaseHeights,
  travelHoistM,
  TRUCK_DECK_M,
  parseWagonPlaceId,
  RAIL_ROW_ID,
  railTractorId,
  cassetteId,
  cassettesOf,
  cassetteTractorId,
  isCassetteId,
  isRailVehicleId,
  GANTRY_REST_M,
  GANTRY_TRAVEL_M,
  parkedTractors,
  trackOf,
  trackPoint,
  trackYaw,
  yardPoint,
  yardYaw,
  type GantryYard,
  railCrossingOf,
  railLayoutOf,
  sectionMiddle,
  STACKER_TRAVEL_M,
  wagonPlaceX,
  type RailLayout,
  type TrainStatus,
  type BlockSpec,
  type Axis,
  type ContainerState,
  type CustodyRef,
  type TransitWorld,
  type TruckStatus,
  type VesselStatus,
  type LaneGraph,
  type LandsideGraph,
  type MotionSegment,
  type Reservation,
  stsSafeHoist,
} from '../engine'
import { planCargo } from '../scenario/bayPlan'
import { isoTypeOf, type ContainerProps } from '../scenario/containerProps'
import { cameBy, leavesBy } from './carrierKind'
import { subjectOfBox, type ColourSubject } from './colourBy'
import type { RobBox } from '../scenario/robBays'
import { planExportYard } from '../scenario/exportYard'
import { driveYaw, shcSpawnYaw } from './shcSpawn'
import { crossingRiseM, type LevelCrossing } from './crossingRise'
import { asideAt, branchM, THROAT_AHEAD_M } from './railThroat'
import { BOGIE_M, FRONT_AXLE_M, roundedPath, truckOnPath, wrapPi, type PlanPoint, type TruckPath } from './truckPath'
import type { Berthing } from './cues'
import { approachS, mooringPose, unmooringPose } from './vesselPassage'
import type { ContainerSize, ScenarioConfig, VesselConfig } from '../scenario/types'
import {
  FENDER_GAP_M,
  HATCH_THICKNESS_M,
  hatchPanelId,
  hatchPanelWidthM,
  hatchPanelZ,
  parseVesselSlotId,
  slotCentre,
  slotX,
  vesselClass,
  type VesselClassSpec,
} from '../scenario/vesselClasses'
import type { Delta, HatchPanelChange, NewContainer, NextLift } from '../worker/protocol'
import type { MovesCount } from './vesselStatus'

/** [A] ISO container outer dimensions (m): length, height, width. */
export const CONTAINER_DIMS: Record<ContainerSize, { length: number; height: number; width: number }> = {
  '20': { length: 6.058, height: 2.591, width: 2.438 },
  '40': { length: 12.192, height: 2.591, width: 2.438 },
  '40HC': { length: 12.192, height: 2.896, width: 2.438 },
}
/** [A] How long an empty spreader takes to go from the height of its last box to that of its next (s): done well before it is lowered. */
const EMPTY_HEIGHT_CHANGE_S = 4
/** Vessel statuses in which a vessel is alongside the quay. */
const ON_QUAY = new Set(['mooring', 'berthed', 'unmooring'])
/** [A] Anchorage: offshore, before the quay's start, so a vessel comes ahead (+X) to any berth. The first one's stern is at `ANCHORAGE_X`. */
const ANCHORAGE_X = -650
const ANCHORAGE_Z = -700
const ANCHORAGE_SPACING_M = 450

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface StsPose {
  gantryX: number
  trolleyZ: number
  /** Spreader (bottom of headblock) height. */
  hoistY: number
}

/** A short sound moment (#129): a spreader locking or unlocking, a box landing, a truck braking to a stop. */
export interface SoundShot {
  t: number
  machine: 'sts' | 'asc' | 'shc' | 'truck'
  id: string
  motion: 'locking' | 'unlocking' | 'landing' | 'braking'
  x: number
  y: number
  z: number
}

interface Handoff {
  t: number
  containerId: string
  from: CustodyRef | null
  to: CustodyRef
}

const CARRIER_KINDS = new Set(['sts', 'asc', 'shc'])
/** Handoffs are kept this long (s) behind the display time. */
const HANDOFF_KEEP_S = 5

interface CustodyEntry {
  t: number
  owner: CustodyRef
  /** Ground positions only: X where the box was set down. */
  x?: number
  /** STS and SHC only: offset from the spreader centre along the machine (twin-20; + is forward for an SHC). */
  dx?: number
  /** Yard slots only: height of the box bottom (#267), from the custody change (or the initial yard). */
  baseY?: number
}

interface StatusEntry {
  t: number
  status: string
  berthX?: number | null
  firstMoveS?: number | null
  moves?: MovesCount
}

/** Where a vessel is drawn: its stern X and the Z offset of its quay-side (0 = alongside). */
export interface VesselPlacement {
  x: number
  zOffset: number
  status: string
  /** Share of its mooring lines made fast (0..1), above 0 only alongside. */
  lines: number
  /** Turn about its middle (rad, Y rotation), 0 = bow along +X: `x` and `zOffset` are where it lies before the turn. */
  yaw: number
}

/** A point aboard, given where it lies with the bow along +X, turned with the vessel (`VesselPlacement.yaw`). */
function turnedAboard(p: VesselPlacement, spec: VesselClassSpec, x: number, z: number): { x: number; z: number } {
  if (p.yaw === 0) return { x, z }
  const middle = vesselMiddle(p, spec)
  const [dx, dz, c, s] = [x - middle.x, z - middle.z, Math.cos(p.yaw), Math.sin(p.yaw)]
  return { x: middle.x + dx * c + dz * s, z: middle.z - dx * s + dz * c }
}

/** What a vessel turns about: the middle of the hull. */
export function vesselMiddle(p: { x: number; zOffset: number }, hull: { loaM: number; beamM: number }): { x: number; z: number } {
  return { x: p.x + hull.loaM / 2, z: p.zOffset - FENDER_GAP_M - hull.beamM / 2 }
}

const AXES: Axis[] = ['gantry', 'trolley', 'hoist', 'x', 'z', 'lift']

/** Where an ASC's spreader is: gantry along Z, trolley along X, hoist = box bottom height. */
export interface AscPose {
  x: number
  z: number
  hoistY: number
}

export interface ShcPose {
  x: number
  z: number
  /** Box bottom height above ground (spreader lift). */
  lift: number
  /** Direction of travel: along X (yaw 0) or along Z (yaw π/2). */
  heading: 'x' | 'z'
  /** Body yaw (rad about +Y, three.js sense; 0 = front towards +X, -π/2 = towards +Z), swinging through corners. */
  yaw: number
  /** Steering angle of the front wheel pairs (rad); the rear pairs steer the opposite way. */
  steerRad: number
  /** Signed distance rolled along the heading since the start (m): wheel roll angle = odometerM / tyre radius. */
  odometerM: number
  /** True while an X or Z motion segment is in progress. */
  travelling: boolean
}

/** [A] A corner takes this long to swing through (shortened on very short legs); peak steer angle. */
const TURN_S = 2
/** A shuttle carrier has its new heading at the latest this far along a spur (m): past that its corner would sweep over a neighbour on the next pad. */
const SPUR_TURN_M = 4.5
const MAX_STEER_RAD = (35 * Math.PI) / 180

/** A truck's legs in one direction, one after the other (`addToRun`): `s` = how far into the run a leg starts (m). */
interface TruckRun {
  t0: number
  fwd: 1 | -1
  start: PlanPoint | null
  legs: { leg: DriveLeg; s: number }[]
  length: number
  /** The curve through the legs, built when first drawn. */
  path: TruckPath | null
}

/** One X/Z leg with the heading it was driven at, precomputed on ingest. */
interface DriveLeg {
  t0: number
  t1: number
  axis: 'x' | 'z'
  from: number
  to: number
  yaw0: number
  yaw1: number
  /** +1 driving forwards, -1 backing up (a leg marked `reverse`, or unmarked and turning more than 135° from the heading). */
  fwd: 1 | -1
  odoStart: number
  seg: MotionSegment
}

/** Where a truck is (plan view, origin = the centre of the box on its chassis) and how its body is turned. */
/** [A] A translifter lifts a cassette this far off the ground (m). */
export const CASSETTE_RAISE_M = 0.1

export interface TruckPose {
  x: number
  /** Above the ground (m): a truck on the level crossing, a cassette on a trailer; else absent. */
  y?: number
  z: number
  /** Body yaw (rad about +Y, three.js sense; 0 = front towards +X, π/2 = towards -Z, the gate queue's heading). */
  yaw: number
  steerRad: number
  /** Signed distance rolled since the start (m): wheel roll angle = odometerM / tyre radius. */
  odometerM: number
  travelling: boolean
  /** In the scene: it has arrived at the gate and has not left yet. */
  visible: boolean
  /** Tractor yaw against the chassis (rad about +Y): the cab leads into a turn and the trailer follows (`truckPath.ts`). */
  articulationRad: number
  /**
   * Where the model sits along its heading (m, truck frame): -3.0675 for a 20 ft box, so that box (drawn at the pose
   * origin) rests on the front twist-locks; 0 for a 40 ft box or no known load (the 40 ft centre is the model origin).
   */
  loadOffsetM: number
}

/** ISO 1161: a single 20 ft box on the front pins of a 40 ft chassis sits 3.0675 m ahead of the 40 ft centre (matches the truck sidecar's `load_20_front`). */
export const TRUCK_BOX20_OFFSET_M = 3.0675
/** The most a tractor swings against its chassis (the truck sidecar's `fifth_wheel` travel). */
export const MAX_ARTICULATION_RAD = (40 * Math.PI) / 180

/** A hatch panel as the scene draws it (TT-R10): centre, size (length along X, width along Z) and the state it is in. */
export interface HatchPanelPose extends Vec3 {
  status: HatchPanelChange['status']
  lengthM: number
  widthM: number
  thicknessM: number
  /** Turned with its vessel (`VesselPlacement.yaw`), 0 anywhere else. */
  yaw: number
  /** `lifted`: the crane that holds it. */
  stsId: string | null
}

/** What the scene knows of a hatch panel before any event: its place on the vessel. */
export interface HatchPanelSpec {
  id: string
  vesselId: string
  bay: number
  index: number
  lengthM: number
  widthM: number
}

/** A container's centre and its yaw (0 = length along X, π/2 = along Z). */
export interface ContainerPose extends Vec3 {
  yaw: number
  /** SHC id when the container is carried by an SHC (the renderer hangs it from that SHC's spreader). */
  carriedBy?: string
  /** A stacked yard box (its neighbours hide some of its faces, #143). */
  yard?: true
}

const emptyAxes = (): Record<Axis, MotionSegment[]> => ({ gantry: [], trolley: [], hoist: [], boom: [], x: [], z: [], lift: [], turn: [], reach: [] })

/** Middle of a carried box ahead of the middle of its reach stacker with the arm in (m); with the arm out it stands over the row or the wagon. */
export const STACKER_BOX_AHEAD_M = 5.9

/** A rail gantry (#602). Its legs stand either side of all the tracks and the row; `box`: where its spreader hangs. */
export interface GantryPose {
  x: number
  z: number
  /** The way the tracks run. */
  yaw: number
  /** Along the tracks, on the engine's own map (m): its wheels turn with it. */
  alongM: number
  /** From the first track, landside (m). */
  trolley: number
  /** Of the spreader, against the tracks. */
  turnRad: number
  /** Underside of the box carried, or of the one the empty spreader is over (m). */
  lift: number
  box: { x: number; z: number; yaw: number }
}

export interface StackerPose {
  x: number
  z: number
  yaw: number
  reach: number
  lift: number
}

/** Index of the last entry with t <= time (entries sorted by t), or -1. */
function lastAtOrBefore<T>(list: T[], time: number, getT: (item: T) => number): number {
  let lo = 0
  let hi = list.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (getT(list[mid]) <= time) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return found
}

export interface ContainerDetail {
  laden: boolean
  isoType: string
  heavy: boolean
  /** Stored properties (colour by, #130); drawn on first use for a pre-filled import. */
  props?: ContainerProps
  /** Sim time since which the box has stood in the yard (negative: before the run), as in the engine. */
  yardSince?: number
}

export class SceneModel {
  readonly config: ScenarioConfig
  readonly seed: number
  readonly containerIds: string[]
  readonly containerSize: Record<string, ContainerSize>
  readonly containerLine: Record<string, string>
  /** What the close-up markings need beyond size and line (#119). */
  readonly containerDetail: Record<string, ContainerDetail>
  /** Pre-filled imports by id: their properties are drawn when a colour mode first asks. */
  private readonly prefillImports = new Map<string, PrefillImport>()
  private readonly vesselIdSet: ReadonlySet<string>
  /** Goes up when a box's way out changes: colours read from it are stale. */
  bookingsVersion = 0
  /** The carriers' state at `colourT`, for the transit status of `colourSubjectAt`. */
  private colourT = 0
  private readonly colourWorld: TransitWorld = {
    vesselStatus: (id) => this.statusAt('vessel', id, this.colourT) as VesselStatus,
    truckStatus: (id) => this.statusAt('truck', id, this.colourT) as TruckStatus,
    trainStatus: (id) => this.statusAt('train', id, this.colourT) as TrainStatus,
  }
  readonly graph: LaneGraph
  /** Landside roads, gate and stalls (null without a landside). */
  readonly landside: LandsideGraph | null
  /** The road of the land-side shuttle carriers with the truck places and landside pads (#577), null where trucks are served at the block ends. */
  readonly landCarriers: LandCarrierGraph | null
  /** Train id → its track where there are several (#602). */
  private readonly trainTrack: Record<string, number> = {}
  /** The rail pad (#564), null without trains. */
  readonly rail: RailLayout | null
  /** Where the trucks' way out crosses the track (#600), and the zones a train takes there; null without a crossing. */
  readonly crossing: (LevelCrossing & { zones: string[] }) | null
  /** Trains that have come into view, in order of arrival. */
  readonly trainIds: string[] = []
  readonly stackerIds: string[] = []
  /** Every ground pad of the blocks, waterside first. */
  readonly pads: readonly { id: string; blockId: string; x: number; z: number }[]
  /** Trucks the scene knows (arrived and not pruned after leaving), in arrival order. */
  readonly truckIds: string[] = []
  /** Rail tractor id → its bay beside the track (#600). */
  private readonly tractorBay: Record<string, { x: number; z: number; yaw: number }> = {}
  /** Size of the box each truck brings or collects (its first leg), as the worker reported it. */
  private truckLoad: Record<string, ContainerSize> = {}
  /** When each known truck first appeared (its arrival at the gate); kept after the status history is pruned. */
  private truckArrival: Record<string, number> = {}
  private readonly vessels: Record<string, VesselConfig>
  private readonly blocks: Record<string, BlockSpec>
  private readonly specs: Record<string, VesselClassSpec>
  private readonly anchorageSlot: Record<string, number>
  private readonly initialPose: Record<string, StsPose>
  private readonly initialShc: Record<string, { x: number; z: number }>
  private readonly initialAsc: Record<string, AscPose> = {}
  private reservations: Record<string, Reservation[]> = {}
  private axisSegments: Record<string, Record<Axis, MotionSegment[]>> = {}
  private drives: Record<string, DriveLeg[]> = {}
  private truckRuns: Record<string, TruckRun[]> = {}
  /** Custody changes in time order, for the sound shots; trimmed by `prune`. */
  private handoffs: Handoff[] = []
  private custody: Record<string, CustodyEntry[]> = {}
  private status: Record<string, StatusEntry[]> = {}
  /** Hatch panels of the vessels' bays (TT-R10), in id order; empty with hatch covers off. */
  readonly hatchPanelIds: string[] = []
  /** Display-only ROB boxes of all vessels (spec #106), drawn in the hulls by `VesselHulls`. */
  readonly robBoxes: readonly RobBox[]
  private readonly hatchSpecs: Record<string, HatchPanelSpec> = {}
  /** Per crane and SHC: its assigned lifts in time order. */
  /** Each lift with the size of the lift before it (`after`), kept on the entry because `prune` drops the entry before. */
  private nextLifts: Record<string, (NextLift & { after?: ContainerSize })[]> = {}
  /** Per panel: its state changes in time order (a panel with none is secured on its hatch). */
  private hatchTimeline: Record<string, HatchPanelChange[]> = {}

  /** The bay plan is regenerated here from config + seed (the same pure generator the engine uses). */
  constructor(config: ScenarioConfig, seed: number = config.seed) {
    this.config = config
    this.seed = seed
    const cargo = planCargo(config, seed)
    // yard start (TT-14): the pre-fill (same pure planner and default strategy as the engine) or an empty yard (no pool)
    const startMode = config.yardStart?.mode
    const emptyStart = (startMode === 'empty' || startMode === 'warmup') && blockSpecs(config).length > 0
    const prefill = prefillOf(config, cargo, seed)
    if (emptyStart) cargo.containers = cargo.containers.filter((c) => c.flow !== 'pool')
    this.containerIds = cargo.containers.map((c) => c.id)
    this.containerSize = Object.fromEntries(cargo.containers.map((c) => [c.id, c.size]))
    this.containerLine = Object.fromEntries(cargo.containers.map((c) => [c.id, c.line]))
    this.containerDetail = Object.fromEntries(
      cargo.containers.map((c) => [c.id, { laden: c.full, isoType: c.props?.isoType ?? isoTypeOf(c.size, c.reefer === true), heavy: c.props?.weightClass === 'HEAVY', props: c.props }]),
    )
    for (const imp of prefill?.imports ?? []) {
      this.containerIds.push(imp.id)
      this.containerSize[imp.id] = imp.size
      this.containerLine[imp.id] = imp.line
      this.containerDetail[imp.id] = { laden: true, isoType: imp.props.isoType, heavy: imp.props.weightClass === 'HEAVY', yardSince: -imp.ageS, props: imp.props }
      this.prefillImports.set(imp.id, imp)
    }
    this.vessels = Object.fromEntries(config.vessels.map((v) => [v.id, v]))
    this.vesselIdSet = new Set(config.vessels.map((v) => v.id))
    this.specs = Object.fromEntries(config.vessels.map((v) => [v.id, vesselClass(v.sizeClass)]))
    this.anchorageSlot = Object.fromEntries(config.vessels.map((v, i) => [v.id, i]))
    this.initialPose = Object.fromEntries(
      config.sts.map((s) => [
        s.id,
        { gantryX: s.gantryX, trolleyZ: config.layout.stsGroundLaneZ0M, hoistY: stsSafeHoist(config, s.id) },
      ]),
    )
    for (const s of config.sts) this.axisSegments[s.id] = emptyAxes()
    this.graph = buildLaneGraph(config)
    this.landside = hasLandside(config) ? landsideGraphOf(config) : null
    this.landCarriers = landCarrierGraphOf(config)
    this.rail = railLayoutOf(config)
    const crossing = this.rail && this.landside && railCrossingOf(this.rail, this.landside)
    this.crossing = crossing ? { ...crossing, trackZ: this.rail!.trackZ } : null
    const park = (id: string, at: { x: number; z: number }, yaw: number, status: string) => {
      this.ensureTruck(id)
      this.tractorBay[id] = { x: at.x, z: at.z, yaw }
      this.status[`truck:${id}`].push({ t: 0, status })
    }
    const cassettes = cassettesOf(config)
    const bays = this.landside?.track?.bays ?? []
    // the tractors stand in their bays from the start, facing the way they drive off
    for (const bay of bays) {
      if (cassettes) park(cassetteId(bay.index), this.landside!.nodes[bay.nodeId], Math.PI / 2, 'at-track')
      else park(railTractorId(bay.index), bay, Math.PI, 'at-track')
    }
    if (cassettes && bays.length > 0) parkedTractors(cassettes.tractors, bays.length).forEach((bay, i) => park(cassetteTractorId(i), this.landside!.nodes[bays[bay].nodeId], Math.PI / 2, 'free'))
    this.rail?.rowOf.forEach((_, i) => {
      const id = `${this.rail!.gantries ? 'RG' : 'RS'}${i + 1}`
      this.stackerIds.push(id)
      this.axisSegments[id] = emptyAxes()
      this.status[`stacker:${id}`] = [{ t: 0, status: 'idle' }]
    })
    this.pads = [...this.graph.pads, ...(this.landCarriers?.pads ?? [])]
    this.blocks = Object.fromEntries(blockSpecs(config).map((b) => [b.id, b]))
    const ascCount = config.yard?.ascsPerBlock ?? 1
    for (const b of Object.values(this.blocks)) {
      for (let n = 1; n <= ascCount; n++) {
        const id = ascIdOf(b.id, n)
        this.axisSegments[id] = emptyAxes()
        this.initialAsc[id] = { x: b.x, z: ascCount === 1 ? b.wtpZ : ascStartZ(b, n), hoistY: travelHoistM(b) }
        this.status[`asc:${id}`] = [{ t: 0, status: 'idle' }]
      }
    }
    this.initialShc = {}
    for (const shc of config.shcs ?? []) {
      this.axisSegments[shc.id] = emptyAxes()
      this.drives[shc.id] = []
      const n = this.graph.nodes[this.graph.parkingNode[shc.id]]
      this.initialShc[shc.id] = { x: n.x, z: n.z }
      this.status[`shc:${shc.id}`] = [{ t: 0, status: 'parked' }]
    }
    for (const id of this.landCarrierIds) {
      const n = this.landCarriers!.nodes[this.landCarriers!.parkingNode[id]]
      this.axisSegments[id] = emptyAxes()
      this.drives[id] = []
      this.initialShc[id] = { x: n.x, z: n.z }
      this.status[`shc:${id}`] = [{ t: 0, status: 'parked' }]
    }
    // export boxes start in the stacks (TT-10); discharge boxes on board
    const placements = prefill ? prefill.placements : emptyStart ? [] : planExportYard(config, cargo)
    const exportSlot = new Map(placements.map((p) => [p.containerId, p.slotId]))
    const baseY = yardBaseHeights(placements)
    const inSlot = (id: string): CustodyEntry => {
      const slotId = exportSlot.get(id) as string
      return { t: 0, owner: { kind: 'yardSlot', id: slotId }, baseY: baseY.get(slotId) }
    }
    for (const c of cargo.containers) {
      this.custody[c.id] = [
        c.flow === 'discharge'
          ? { t: 0, owner: { kind: 'vesselSlot', id: c.slotId } }
          : emptyStart
            ? { t: 0, owner: { kind: 'external', id: 'outside' } } // booked exports wait outside until a truck brings them
            : inSlot(c.id),
      ]
    }
    for (const imp of prefill?.imports ?? []) this.custody[imp.id] = [inSlot(imp.id)]
    this.robBoxes = cargo.rob
    if (hatchEnabled(config)) this.createHatchPanels(cargo.slots, cargo.robBays)
    for (const v of config.vessels) this.status[`vessel:${v.id}`] = [{ t: 0, status: 'scheduled' }]
    for (const s of config.sts) this.status[`sts:${s.id}`] = [{ t: 0, status: 'idle' }]
  }

  /** One panel per hatch panel position of every bay that has a slot (the engine's `createHatchPanels`). */
  private createHatchPanels(slots: readonly { vesselId: string; bay: number }[], robBays: Record<string, number[]>): void {
    const bays = new Map<string, Set<number>>()
    for (const slot of slots) {
      let set = bays.get(slot.vesselId)
      if (!set) bays.set(slot.vesselId, (set = new Set()))
      set.add(slot.bay)
    }
    for (const [id, list] of Object.entries(robBays)) {
      let set = bays.get(id)
      if (!set) bays.set(id, (set = new Set()))
      for (const bay of list) set.add(bay)
    }
    for (const v of this.config.vessels) {
      const spec = this.specs[v.id]
      const settings = spec.hatch // the scenario overrides only timings and the stack limit, never the panels
      for (const bay of [...(bays.get(v.id) ?? [])].sort((a, b) => a - b)) {
        for (let index = 0; index < settings.panels; index++) {
          const id = hatchPanelId(v.id, bay, index)
          this.hatchPanelIds.push(id)
          this.hatchSpecs[id] = { id, vesselId: v.id, bay, index, lengthM: settings.panelLengthM, widthM: hatchPanelWidthM(spec, index) }
          this.hatchTimeline[id] = []
        }
      }
    }
  }

  get stsIds(): string[] {
    return this.config.sts.map((s) => s.id)
  }

  /** Every shuttle carrier: those of the ships, then those that serve trucks (#577). */
  get shcIds(): string[] {
    return [...(this.config.shcs ?? []).map((s) => s.id), ...this.landCarrierIds]
  }

  get landCarrierIds(): string[] {
    return Object.keys(this.landCarriers?.parkingNode ?? {})
  }

  /** The ASCs of every yard block, waterside first (present whenever blocks exist; idle if the ASC subsystem is off). */
  get ascIds(): string[] {
    return Object.keys(this.initialAsc)
  }

  /** The block an ASC works. */
  blockOfAsc(ascId: string): BlockSpec {
    return this.blocks[ascId.replace(/-ASC\d+$/, '')]
  }

  /** The rail segments of a block's ASC rail (zone ids as in the engine's reservations), waterside first. */
  railSegments(blockId: string): { zone: string; z0: number; z1: number }[] {
    const b = this.blocks[blockId]
    const ids = railSegmentIds(b, railStartZ(b), railEndZ(b))
    return ids.map((zone) => {
      const [z0, z1] = railSegmentSpan(b, Number(zone.slice(zone.lastIndexOf(':R') + 2)))
      return { zone, z0, z1 }
    })
  }

  get blockList(): BlockSpec[] {
    return Object.values(this.blocks)
  }

  get vesselIds(): string[] {
    return this.config.vessels.map((v) => v.id)
  }

  vesselConfig(id: string): VesselConfig {
    return this.vessels[id]
  }

  vesselSpec(id: string): VesselClassSpec {
    return this.specs[id]
  }

  /** The ROB boxes of one vessel (spec #106): what its hull draws. */
  robBoxesOf(vesselId: string): RobBox[] {
    return this.robBoxes.filter((b) => b.vesselId === vesselId)
  }

  /** A box created during the run (a truck brought it). */
  private addContainer(c: NewContainer): void {
    if (this.containerSize[c.id]) return
    this.containerIds.push(c.id)
    this.containerSize[c.id] = c.size
    this.containerLine[c.id] = c.line
    this.containerDetail[c.id] = { laden: c.full ?? true, isoType: c.isoType ?? isoTypeOf(c.size, false), heavy: c.heavy ?? false, props: c.props }
    this.custody[c.id] = []
  }

  /** Start tracking a truck the first time the engine mentions it. */
  private ensureTruck(id: string): void {
    if (this.axisSegments[id]) return
    this.axisSegments[id] = emptyAxes()
    this.drives[id] = []
    this.truckRuns[id] = []
    this.status[`truck:${id}`] = []
    this.truckIds.push(id)
  }

  private ensureTrain(id: string): void {
    if (this.axisSegments[id]) return
    this.axisSegments[id] = emptyAxes()
    this.status[`train:${id}`] = []
    this.trainIds.push(id)
  }

  apply(delta: Delta): void {
    for (const c of delta.newContainers ?? []) this.addContainer(c)
    for (const e of delta.entities) if (e.kind === 'truck') this.ensureTruck(e.id)
    for (const plan of delta.motion) if (this.landside && (/^T\d+$/.test(plan.entityId) || isRailVehicleId(plan.entityId))) this.ensureTruck(plan.entityId)
    for (const e of delta.entities) if (e.kind === 'train') this.ensureTrain(e.id)
    for (const plan of delta.motion) if (this.rail && /^TRAIN\d+$/.test(plan.entityId)) this.ensureTrain(plan.entityId)
    for (const plan of delta.motion) {
      const axes = this.axisSegments[plan.entityId]
      if (!axes) continue
      const truck = this.truckRuns[plan.entityId] !== undefined
      for (const seg of plan.segments) {
        // a truck's plan is sent again whole when it grows (the gate queue moves up): take only what is new
        const known = truck ? axes[seg.axis][axes[seg.axis].length - 1] : undefined
        if (known && (seg.t0 < known.t0 || (seg.t0 === known.t0 && seg.to === known.to))) continue
        axes[seg.axis].push(seg)
        if (this.drives[plan.entityId] && (seg.axis === 'x' || seg.axis === 'z')) this.addDrive(plan.entityId, seg)
      }
      if (truck) this.startRuns(plan.entityId)
    }
    for (const c of delta.custody) {
      const list = this.custody[c.containerId]
      if (!list) continue
      this.handoffs.push({ t: c.t, containerId: c.containerId, from: list.length > 0 ? list[list.length - 1].owner : null, to: c.owner })
      list.push({ t: c.t, owner: c.owner, x: c.x, dx: c.dx, baseY: c.baseY })
      this.logT.push(c.t)
      this.logBox.push(this.containerIndexOf(c.containerId))
    }
    for (const e of delta.entities) {
      this.status[`${e.kind}:${e.id}`]?.push({ t: e.t, status: e.status, berthX: e.berthX, firstMoveS: e.firstMoveS, moves: e.moves })
      if (e.track !== undefined) this.trainTrack[e.id] = e.track
      if (e.kind === 'truck' && !isRailVehicleId(e.id)) this.truckArrival[e.id] ??= e.t
      if (e.kind === 'truck' && e.loadSize) this.truckLoad[e.id] = e.loadSize
    }
    for (const { containerId, outbound, plannedDepartureS } of delta.bookings ?? []) {
      const detail = this.containerDetail[containerId]
      const props = detail?.props ?? this.prefillImports.get(containerId)?.props
      if (detail && props) detail.props = { ...props, outbound, plannedDepartureS }
      this.bookingsVersion++
    }
    for (const l of delta.nextLifts ?? []) {
      const list = (this.nextLifts[l.equipmentId] ??= [])
      list.push({ ...l, after: list[list.length - 1]?.size })
    }
    for (const r of delta.reservations ?? []) (this.reservations[r.zone] ??= []).push(r)
    for (const h of delta.hatch ?? []) this.hatchTimeline[h.panelId]?.push(h)
  }

  /** Records an X/Z leg with its heading, swing and direction of rolling (legs arrive in time order). */
  private addDrive(shcId: string, seg: MotionSegment): void {
    const list = this.drives[shcId]
    const d = seg.to - seg.from
    if (d === 0) return
    const prev = list[list.length - 1]
    const target = driveYaw(seg.axis as 'x' | 'z', seg.from, seg.to)
    // a truck appears facing its first drive (the access road, #146: north; the terminal road: towards the gate);
    // a shuttle carrier too (#142), so its first move needs no turn on the spot
    const yawPrev = prev ? prev.yaw1 : this.truckIds.includes(shcId) ? (seg.axis === 'x' ? target : Math.PI / 2) : shcSpawnYaw({ axis: seg.axis as 'x' | 'z', from: seg.from, to: seg.to })
    const turn = wrapPi(target - yawPrev)
    // #454: a marked leg is backed along tail first whatever the turn; an unmarked one is backed up when it turns more
    // than 135 degrees (the old rule). Backing up keeps the heading on a straight leg (the body lines up with the leg,
    // tail first, on any other).
    const reverse = seg.reverse ?? Math.abs(turn) > (3 * Math.PI) / 4
    const align = seg.reverse ? wrapPi(target + Math.PI - yawPrev) : 0
    const delta = !reverse ? turn : Math.abs(align) < 1e-9 ? 0 : align
    const odoPrev = prev ? prev.odoStart + prev.fwd * Math.abs(prev.to - prev.from) : 0
    list.push({
      t0: seg.t0,
      t1: seg.t1,
      axis: seg.axis as 'x' | 'z',
      from: seg.from,
      to: seg.to,
      yaw0: yawPrev,
      yaw1: yawPrev + delta,
      fwd: reverse ? -1 : 1,
      odoStart: odoPrev,
      seg,
    })
    if (this.truckIds.includes(shcId)) this.addToRun(shcId, list[list.length - 1], prev)
  }

  /** Reservations active at `time` (zone → holder). */
  activeReservations(time: number): Record<string, string> {
    const active: Record<string, string> = {}
    for (const [zone, list] of Object.entries(this.reservations)) {
      const r = list.find((x) => x.from <= time && time < x.to)
      if (r) active[zone] = r.holder
    }
    return active
  }

  /**
   * A truck's run: the legs it drives one after the other in one direction (forwards or in reverse), drawn as one curve
   * (`truckPath.ts`). A new run starts where it changes direction or sets off round a corner from a stand.
   */
  private addToRun(id: string, leg: DriveLeg, prev: DriveLeg | undefined): void {
    const runs = (this.truckRuns[id] ??= [])
    const run = runs[runs.length - 1]
    const along = !prev || (prev.axis === leg.axis && Math.sign(prev.to - prev.from) === Math.sign(leg.to - leg.from))
    if (run && prev && run.fwd === leg.fwd && (along || Math.abs(prev.t1 - leg.t0) < 1e-6)) {
      run.legs.push({ leg, s: run.length })
      run.length += Math.abs(leg.to - leg.from)
      run.path = null
    } else runs.push({ t0: leg.t0, fwd: leg.fwd, start: null, legs: [{ leg, s: 0 }], length: Math.abs(leg.to - leg.from), path: null })
  }

  /** Where a run starts: its first leg gives one coordinate, the truck's other axis at that moment the other. */
  private startRuns(id: string): void {
    for (const run of this.truckRuns[id] ?? []) {
      if (run.start) continue
      const { leg } = run.legs[0]
      run.start = leg.axis === 'x' ? { x: leg.from, z: this.truckAxisAt(id, 'z', leg.t0) } : { x: this.truckAxisAt(id, 'x', leg.t0), z: leg.from }
    }
  }

  /** A truck's X or Z on the engine's own line (the gate's spawn point before anything is known). */
  private truckAxisAt(id: string, axis: 'x' | 'z', time: number): number {
    const list = this.axisSegments[id]?.[axis] ?? []
    const bay = this.tractorBay[id]
    if (list.length === 0 && bay) return bay[axis]
    if (list.length === 0) return (axis === 'x' ? this.landside?.gate.queueX : this.landside?.gate.spawnZ) ?? 0
    const i = lastAtOrBefore(list, time, (s) => s.t0)
    return i < 0 ? list[0].from : positionAt(list[i], time)
  }

  /** How far a truck stands ahead of the box centre the engine places (m): behind it with a single 20 ft box, which sits on the front pins. */
  private truckLoadOffset(id: string): number {
    // a tractor's box stands in the middle of its trailer whatever its length: it does not go on the public road
    return this.truckLoad[id] === '20' && !isRailVehicleId(id) ? -TRUCK_BOX20_OFFSET_M : 0
  }

  /** Where a truck is drawn on its run at `time`, or null before its first. */
  private truckOnRun(id: string, time: number): ReturnType<typeof truckOnPath> | null {
    const runs = this.truckRuns[id] ?? []
    const run = runs[lastAtOrBefore(runs, time, (r) => r.t0)]
    if (!run?.start) return null
    const first = run.legs[0].leg
    if (!run.path) {
      const points = [run.start]
      for (const { leg } of run.legs) points.push({ ...points[points.length - 1], [leg.axis]: leg.to })
      run.path = roundedPath(points, first.yaw0 + (run.fwd === 1 ? 0 : Math.PI))
    }
    const { leg, s } = run.legs[lastAtOrBefore(run.legs, time, (l) => l.leg.t0)]
    const pose = truckOnPath(run.path, s + Math.abs(positionAt(leg.seg, time) - leg.from), run.fwd === 1, MAX_ARTICULATION_RAD, MAX_STEER_RAD, this.truckLoadOffset(id))
    // a run that does not start the way the truck stands (only a drive from a stand round a corner): it turns on the spot first
    const off = wrapPi(first.yaw0 - (run.path.at(0).yaw + (run.fwd === 1 ? 0 : Math.PI)))
    const p = Math.min(1, Math.max(0, (time - first.t0) / Math.max(1e-6, Math.min(TURN_S, (first.t1 - first.t0) * 0.6))))
    if (Math.abs(off) > 1e-6 && p < 1) {
      pose.yaw += off * (1 - p * p * (3 - 2 * p))
      pose.steerRad = -Math.sign(off) * MAX_STEER_RAD * Math.sin(Math.PI * p)
    }
    return pose
  }

  /** Drop history no longer needed to draw times >= `time` (display time never goes back). */
  prune(time: number): void {
    for (const axes of Object.values(this.axisSegments)) {
      for (const axis of AXES) {
        const list = axes[axis]
        const i = lastAtOrBefore(list, time, (s) => s.t0)
        if (i > 0) list.splice(0, i)
      }
    }
    for (const list of Object.values(this.hatchTimeline)) {
      const i = lastAtOrBefore(list, time, (e) => e.t)
      if (i > 0) list.splice(0, i)
    }
    for (const list of [...Object.values(this.custody), ...Object.values(this.status), ...Object.values(this.nextLifts)]) {
      const i = lastAtOrBefore(list, time, (e: { t: number }) => e.t)
      if (i > 0) list.splice(0, i)
    }
    for (const list of [...Object.values(this.drives), ...Object.values(this.truckRuns)]) {
      const i = lastAtOrBefore(list, time, (l: { t0: number }) => l.t0)
      if (i > 0) list.splice(0, i)
    }
    const keep = this.handoffs.findIndex((h) => h.t >= time - HANDOFF_KEEP_S)
    if (keep !== 0) this.handoffs.splice(0, keep < 0 ? this.handoffs.length : keep)
    for (const [zone, list] of Object.entries(this.reservations)) this.reservations[zone] = list.filter((r) => r.to >= time)
    // trucks that left before `time` are not drawn any more: forget them
    for (const id of [...this.truckIds]) {
      const list = this.status[`truck:${id}`] ?? []
      const last = list[list.length - 1]
      if (!last || last.status !== 'gone' || last.t >= time) continue
      this.truckIds.splice(this.truckIds.indexOf(id), 1)
      delete this.truckLoad[id]
      delete this.truckArrival[id]
      delete this.axisSegments[id]
      delete this.drives[id]
      delete this.truckRuns[id]
      delete this.status[`truck:${id}`]
    }
  }

  /** Where a truck is at `time` (the spawn point at the gate before its first move). */
  truckPose(id: string, time: number): TruckPose {
    const pose = this.flatTruckPose(id, time)
    const yard = this.rail?.gantries
    if (!yard || !this.tractorBay[id]) return pose
    // the rail terminal stands at an angle; the engine plans on a flat map (`engine/cassetteYard.ts`)
    const y = isCassetteId(id) ? this.cassetteRaise(id, time) : 0
    return { ...pose, ...yardPoint(yard, pose.x, pose.z), yaw: yardYaw(yard, pose.x, pose.z, pose.yaw), ...(y > 0 ? { y } : {}) }
  }

  /** How far a tractor's trailer holds a cassette off the ground (m): it goes up just before a trip and down just after, never while a crane works at it. */
  private cassetteRaise(id: string, time: number): number {
    let near = Infinity
    for (const axis of ['x', 'z'] as const) {
      const list = this.axisSegments[id]?.[axis] ?? []
      const i = lastAtOrBefore(list, time, (s) => s.t0)
      // a pause within a trip, to line up, is shorter than the first of these
      if (i >= 0) near = Math.min(near, Math.max(0, (time - list[i].t1 - 12) / 10))
      if (list[i + 1]) near = Math.min(near, Math.max(0, (list[i + 1].t0 - time - 3) / 10))
    }
    const u = Math.max(0, 1 - near)
    return CASSETTE_RAISE_M * u * u * (3 - 2 * u)
  }

  /** On the engine's own map. */
  private flatTruckPose(id: string, time: number): TruckPose {
    const list = this.status[`truck:${id}`] ?? []
    const i = lastAtOrBefore(list, time, (e) => e.t)
    const visible = i >= 0 && list[i].status !== 'gone'
    const drive = this.driveState(id, time)
    const resting = this.drives[id]?.length || this.tractorBay[id] ? drive : { ...drive, yaw: Math.PI / 2 }
    const loadOffsetM = this.truckLoadOffset(id)
    const line = { x: this.truckAxisAt(id, 'x', time), z: this.truckAxisAt(id, 'z', time) }
    const run = this.truckOnRun(id, time)
    if (!run) return { ...line, ...resting, visible, articulationRad: 0, loadOffsetM }
    const { straight, ...onRun } = run
    // off the corners a truck stands exactly where the engine has it
    const pose = { ...resting, ...onRun, ...(straight ? line : {}), visible, loadOffsetM }
    const y = this.crossing ? this.riseUnder(pose) : 0
    return y > 0 ? { ...pose, y } : pose
  }

  /** How high the crossing lifts a truck: between its front axle and its trailer's middle one. */
  private riseUnder({ x, z, yaw }: { x: number; z: number; yaw: number }): number {
    const at = (m: number) => crossingRiseM(this.crossing, x + Math.cos(yaw) * m, z - Math.sin(yaw) * m)
    const [front, rear] = [at(FRONT_AXLE_M), at(BOGIE_M)]
    return rear + ((front - rear) * -BOGIE_M) / (FRONT_AXLE_M - BOGIE_M)
  }

  /** A train has the level crossing to itself at `time`. */
  crossingClosed(time: number): boolean {
    return (this.reservations[this.crossing?.zones[0] ?? ''] ?? []).some((r) => r.from <= time && time < r.to && r.holder.startsWith('TRAIN'))
  }

  /** The truck that arrives next at or after `time` (earliest known arrival; the engine may already be ahead of the display), or null when none is known yet. */
  nextTruckArrival(time: number): { id: string; t: number } | null {
    let best: { id: string; t: number } | null = null
    for (const id of this.truckIds) {
      const t = this.truckArrival[id]
      if (t !== undefined && t >= time && (!best || t < best.t)) best = { id, t }
    }
    return best
  }

  /** Where a truck is in its visit at `time`: not yet arrived, in the terminal, or gone (also for an id the scene does not know). */
  truckPhase(id: string, time: number): 'waiting' | 'present' | 'gone' {
    if (!this.truckIds.includes(id)) return 'gone'
    const list = this.status[`truck:${id}`] ?? []
    const i = lastAtOrBefore(list, time, (e) => e.t)
    if (i < 0) return 'waiting'
    return list[i].status === 'gone' ? 'gone' : 'present'
  }

  /** How far a train stands from its place along the track (m, + = east, on its way in or out), or null while it is not in sight. */
  trainOffset(id: string, time: number): number | null {
    const list = this.axisSegments[id]?.x ?? []
    const i = lastAtOrBefore(list, time, (s) => s.t0)
    // the way in ends where it stands (0), the way out starts there
    return i < 0 || (list[i].from === 0 && time >= list[i].t1) ? null : positionAt(list[i], time)
  }

  /** A place on a track, `x` along it, with the way it runs (yaw): for a train, a place on its own track. */
  onTrack(x: number, trackZ: number): { x: number; z: number; yaw: number } {
    const yard = this.rail?.gantries
    if (!yard) return { x, z: trackZ, yaw: 0 }
    const line = this.lineAt(x, trackZ)
    return { ...trackPoint(yard, x, line.z), yaw: trackYaw(yard) + line.yaw }
  }

  /** On the engine's map: where a track runs at `x`, past its end too, where it runs into the first one (`railThroat.ts`). */
  lineAt(x: number, trackZ: number): { z: number; yaw: number } {
    const rail = this.rail as RailLayout
    const aside = trackZ - rail.trackZ
    const past = x - (rail.trainX0 + rail.trainM + THROAT_AHEAD_M)
    if (past <= 0 || aside <= 0) return { z: trackZ, yaw: 0 }
    const at = (m: number) => asideAt(aside, branchM(aside) - m)
    return { z: rail.trackZ + at(past), yaw: Math.atan2(at(past) - at(past + 1), 1) }
  }

  /** The track a train has (z on the engine's map; several only with rail gantries). */
  trainTrackZ(id: string): number {
    return trackOf(this.rail as RailLayout, { track: this.trainTrack[id] })
  }

  /** A rail gantry at `time` (#602): where it stands along the tracks (on the first one), its trolley from there and the spreader's turn against the tracks. */
  gantryPose(id: string, time: number): GantryPose {
    const rail = this.rail as RailLayout
    const x = this.stackerAxis(id, 'x', time, sectionMiddle(rail, this.stackerIds.indexOf(id)))
    const trolley = this.stackerAxis(id, 'trolley', time, GANTRY_REST_M)
    const turnRad = ((rail.gantries as GantryYard).towardsGate * this.stackerAxis(id, 'turn', time, 0) * Math.PI) / 180
    return { ...this.onTrack(x, rail.trackZ), alongM: x, trolley, turnRad, lift: this.stackerAxis(id, 'lift', time, GANTRY_TRAVEL_M), box: this.onTrack(x, rail.trackZ + trolley) }
  }

  private stackerAxis(id: string, axis: Axis, time: number, initial: number): number {
    const list = this.axisSegments[id]?.[axis] ?? []
    const i = lastAtOrBefore(list, time, (s) => s.t0)
    return i < 0 ? (list[0]?.from ?? initial) : positionAt(list[i], time)
  }

  /** A reach stacker at `time`: along its lane, heading (yaw 0 = along it, to the east), arm out from its travel position and spreader height (m). */
  stackerPose(id: string, time: number): StackerPose {
    const rail = this.rail as RailLayout
    const value = (axis: Axis, initial: number) => this.stackerAxis(id, axis, time, initial)
    const x = value('x', sectionMiddle(rail, this.stackerIds.indexOf(id)))
    // the engine counts degrees from the row (0) over east (90) to the track (180)
    const yaw = ((90 - value('turn', 90)) * Math.PI) / 180
    return { x, z: rail.laneZ, yaw, reach: value('reach', 0), lift: value('lift', STACKER_TRAVEL_M) }
  }

  shcPose(shcId: string, time: number): ShcPose {
    const axes = this.axisSegments[shcId]
    const start = this.initialShc[shcId] ?? { x: 0, z: 0 }
    const last = (axis: Axis) => {
      const list = axes?.[axis] ?? []
      return { list, i: lastAtOrBefore(list, time, (s) => s.t0) }
    }
    const value = (axis: Axis, initial: number) => {
      const { list, i } = last(axis)
      if (list.length === 0) return initial
      return i < 0 ? list[0].from : positionAt(list[i], time)
    }
    const lx = last('x')
    const lz = last('z')
    const tx = lx.i >= 0 ? lx.list[lx.i].t0 : -Infinity
    const tz = lz.i >= 0 ? lz.list[lz.i].t0 : -Infinity
    return {
      x: value('x', start.x),
      z: value('z', start.z),
      lift: value('lift', 0),
      heading: tz > tx ? 'z' : 'x',
      ...this.driveState(shcId, time),
    }
  }

  /** Yaw, steering, wheel odometer and whether the SHC is driving, from the precomputed legs. */
  private driveState(shcId: string, time: number): Pick<ShcPose, 'yaw' | 'steerRad' | 'odometerM' | 'travelling'> {
    const list = this.drives[shcId] ?? []
    const i = lastAtOrBefore(list, time, (l) => l.t0)
    // before the first leg: facing it (#142), or along the parking row towards the work when none is known yet
    if (i < 0) return { yaw: this.tractorBay[shcId] ? this.tractorBay[shcId].yaw : list.length > 0 && !this.truckIds.includes(shcId) ? list[0].yaw0 : shcSpawnYaw(null), steerRad: 0, odometerM: 0, travelling: false }
    const leg = list[i]
    const travelledM = Math.abs(positionAt(leg.seg, time) - leg.from)
    const swing = leg.yaw1 - leg.yaw0
    const turnS = Math.max(1e-6, Math.min(TURN_S, (leg.t1 - leg.t0) * 0.6))
    const p = Math.min(1, Math.max(0, (time - leg.t0) / turnS, leg.axis === 'z' ? travelledM / SPUR_TURN_M : 0))
    const smooth = p * p * (3 - 2 * p)
    const turning = Math.abs(swing) > 1e-6 && p < 1
    return {
      yaw: leg.yaw0 + swing * smooth,
      steerRad: turning ? Math.sign(swing) * MAX_STEER_RAD * Math.sin(Math.PI * p) : 0,
      odometerM: leg.odoStart + leg.fwd * travelledM,
      travelling: time < leg.t1,
    }
  }

  ascPose(ascId: string, time: number): AscPose {
    const axes = this.axisSegments[ascId]
    const start = this.initialAsc[ascId] ?? { x: 0, z: 0, hoistY: 0 }
    const value = (axis: Axis, initial: number) => {
      const list = axes?.[axis] ?? []
      if (list.length === 0) return initial
      const i = lastAtOrBefore(list, time, (s) => s.t0)
      return i < 0 ? list[0].from : positionAt(list[i], time)
    }
    return { x: value('trolley', start.x), z: value('gantry', start.z), hoistY: value('hoist', start.hoistY) }
  }

  /** The lift a crane or SHC was last sent to by `time` (it may have made it already), undefined before the first. */
  nextLift(id: string, time: number): (NextLift & { after?: ContainerSize }) | undefined {
    const list = this.nextLifts[id] ?? []
    return list[lastAtOrBefore(list, time, (l) => l.t)]
  }

  /**
   * Height of the box an empty spreader is set for (m): the box of its next lift, reached smoothly in `EMPTY_HEIGHT_CHANGE_S`
   * from the moment the lift was given, and kept after the set-down until the next one. A high cube before the first lift.
   */
  emptyLiftHeight(id: string, time: number): number {
    const lift = this.nextLift(id, time)
    if (!lift) return CONTAINER_DIMS['40HC'].height
    const from = CONTAINER_DIMS[lift.after ?? '40HC'].height
    const p = Math.min(1, Math.max(0, (time - lift.t) / EMPTY_HEIGHT_CHANGE_S))
    return from + (CONTAINER_DIMS[lift.size].height - from) * p * p * (3 - 2 * p)
  }

  /** True while the STS or ASC `id` travels along its rails at `time` (a gantry-axis segment is in progress). Drives the gantry beacons. */
  isGantrying(id: string, time: number): boolean {
    const list = this.axisSegments[id]?.gantry ?? []
    const i = lastAtOrBefore(list, time, (s) => s.t0)
    return i >= 0 && time < list[i].t1 && list[i].from !== list[i].to
  }

  hoistMotion(id: string, time: number): 'raising' | 'lowering' | null {
    const list = this.axisSegments[id]?.hoist ?? []
    const segment = list[lastAtOrBefore(list, time, (s) => s.t0)]
    if (!segment || time >= segment.t1 || segment.from === segment.to) return null
    return segment.to > segment.from ? 'raising' : 'lowering'
  }

  /** True while an STS or ASC trolley or hoist segment is in progress at `time`. */
  isWorking(id: string, time: number): boolean {
    const axes = this.axisSegments[id]
    if (!axes) return false
    return (['trolley', 'hoist'] as const).some((axis) => {
      const list = axes[axis]
      const i = lastAtOrBefore(list, time, (s) => s.t0)
      return i >= 0 && time < list[i].t1 && list[i].from !== list[i].to
    })
  }

  private driveLegAt(id: string, time: number): DriveLeg | null {
    const list = this.drives[id]
    if (!list) return null
    const i = lastAtOrBefore(list, time, (l) => l.t0)
    return i >= 0 && time < list[i].t1 ? list[i] : null
  }

  /** True while an SHC or truck is under way (a drive leg is in progress). */
  isDriving(id: string, time: number): boolean {
    return this.driveLegAt(id, time) !== null
  }

  /** True while an SHC or truck backs up (a drive leg marked `reverse`, or one against its heading): the reversing beeper. */
  isReversing(id: string, time: number): boolean {
    return this.driveLegAt(id, time)?.fwd === -1
  }

  /**
   * The sound moments in `(t0, t1]`: a box picked up (spreader locks) or set down (unlocks and lands) by an STS, ASC
   * or SHC, and a truck's drive leg ending (air brake). Windowed rather than asked at a time, so a short sound is
   * still found when playback is fast and a frame spans many seconds.
   */
  shotsBetween(t0: number, t1: number): SoundShot[] {
    const out: SoundShot[] = []
    let lo = 0
    let hi = this.handoffs.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.handoffs[mid].t <= t0) lo = mid + 1
      else hi = mid
    }
    for (let i = lo; i < this.handoffs.length && this.handoffs[i].t <= t1; i++) {
      const h = this.handoffs[i]
      const fromCarrier = h.from && CARRIER_KINDS.has(h.from.kind) && !(h.to.kind === h.from.kind && h.to.id === h.from.id)
      const toCarrier = CARRIER_KINDS.has(h.to.kind) && !(h.from && h.to.kind === h.from.kind && h.to.id === h.from.id)
      const at = this.containerCentre(h.containerId, h.t) // where the box is at the change: under the new owner
      if (!at) continue
      if (toCarrier) out.push({ t: h.t, machine: h.to.kind as SoundShot['machine'], id: h.to.id, motion: 'locking', ...at })
      if (fromCarrier && h.from) {
        out.push({ t: h.t, machine: h.from.kind as SoundShot['machine'], id: h.from.id, motion: 'unlocking', ...at })
        if (!toCarrier) out.push({ t: h.t, machine: h.from.kind as SoundShot['machine'], id: h.from.id, motion: 'landing', ...at })
      }
    }
    for (const id of this.truckIds) {
      for (const leg of this.drives[id] ?? []) {
        if (leg.t1 <= t0 || leg.t1 > t1 || leg.seg.v1) continue // rolling on round a corner is not a stop
        const p = this.truckPose(id, leg.t1)
        out.push({ t: leg.t1, machine: 'truck', id, motion: 'braking', x: p.x, y: 1.5, z: p.z })
      }
    }
    return out
  }

  stsPose(stsId: string, time: number): StsPose {
    const axes = this.axisSegments[stsId]
    const pose = { ...this.initialPose[stsId] }
    if (!axes) return pose
    const value = (axis: Axis, initial: number) => {
      const list = axes[axis]
      if (list.length === 0) return initial
      const i = lastAtOrBefore(list, time, (s) => s.t0)
      return i < 0 ? list[0].from : positionAt(list[i], time)
    }
    return {
      gantryX: value('gantry', pose.gantryX),
      trolleyZ: value('trolley', pose.trolleyZ),
      hoistY: value('hoist', pose.hoistY),
    }
  }

  /**
   * Boom angle of an STS at `time` (degrees above horizontal, #298), from its boom motion segments. Before the first
   * segment it is that segment's start angle; a crane with no boom segment so far is at the working angle in boom
   * mode off and stowed (raised, idle) in boom mode real.
   */
  boomAngleDeg(stsId: string, time: number): number {
    const b = stsBoom(this.config)
    return boomAngleAt(this.axisSegments[stsId]?.boom ?? [], time, this.config.subsystems?.boom === 'real' ? b.stowedDeg : b.workingDeg)
  }

  /** The panel's state change in force at `time` (undefined = secured since the start). */
  private hatchEntry(id: string, time: number): HatchPanelChange | undefined {
    const list = this.hatchTimeline[id] ?? []
    const i = lastAtOrBefore(list, time, (e) => e.t)
    return i < 0 ? undefined : list[i]
  }

  hatchPanelSpec(id: string): HatchPanelSpec | undefined {
    return this.hatchSpecs[id]
  }

  /**
   * Where a hatch panel is at `time` (TT-R10), or null when its vessel is not in the scene. Panel state is the engine's:
   * on its hatch (secured, unsecured, replaced), hanging from its crane's spreader (lifted: the panel's top face is at
   * the spreader height), or stacked in its laydown bay.
   */
  hatchPanelPose(id: string, time: number): HatchPanelPose | null {
    const panel = this.hatchSpecs[id]
    if (!panel) return null
    const entry = this.hatchEntry(id, time)
    const status = entry?.status ?? 'secured'
    const base = { status, yaw: 0, lengthM: panel.lengthM, widthM: panel.widthM, thicknessM: HATCH_THICKNESS_M }
    const half = HATCH_THICKNESS_M / 2
    if (status === 'lifted' && entry?.stsId) {
      const p = this.stsPose(entry.stsId, time)
      return { ...base, x: p.gantryX, y: p.hoistY - half, z: p.trolleyZ, stsId: entry.stsId }
    }
    if (status === 'in-laydown' && entry) {
      return { ...base, x: entry.x ?? 0, y: laydownTopY((entry.level ?? 0) + 1) - half, z: laydownCentreZ(this.config, panel.widthM), stsId: null }
    }
    const placement = this.vesselPlacement(panel.vesselId, time)
    if (!placement) return null
    const spec = this.specs[panel.vesselId]
    const at = turnedAboard(placement, spec, slotX(spec, placement.x, panel.bay), hatchPanelZ(spec, panel.index) + placement.zOffset)
    return { ...base, ...at, y: spec.deckHeightM - half, stsId: null, yaw: placement.yaw }
  }

  statusAt(kind: 'sts' | 'vessel' | 'shc' | 'asc' | 'truck' | 'hatch' | 'train' | 'stacker', id: string, time: number): string {
    if (kind === 'hatch') return this.hatchEntry(id, time)?.status ?? 'secured'
    const list = this.status[`${kind}:${id}`] ?? []
    const i = lastAtOrBefore(list, time, (e) => e.t)
    return i < 0 ? 'unknown' : list[i].status
  }

  /** A vessel's status at `time` and when it entered mooring, berthed and departed (null before), from the status timeline (#126). */
  vesselStatusTimes(id: string, time: number): { status: string; mooringS: number | null; berthedS: number | null; departedS: number | null; firstMoveS: number | null } {
    const list = this.status[`vessel:${id}`] ?? []
    const upTo = lastAtOrBefore(list, time, (e) => e.t)
    const seen = (status: string): number | null => {
      for (let i = 0; i <= upTo; i++) if (list[i].status === status) return list[i].t
      return null
    }
    return { status: upTo < 0 ? 'unknown' : list[upTo].status, mooringS: seen('mooring'), berthedS: seen('berthed'), departedS: seen('departed'), firstMoveS: this.firstMoveSeen(list, upTo) }
  }

  /** Vessels sailing in or already in at `time`: when mooring started and when the drawn hull is alongside. */
  berthings(time: number): Berthing[] {
    const inS = approachS(this.config.quay.mooringS)
    return this.vesselIds.flatMap((vesselId) => {
      // read every frame: both are near the start of the list, so neither search walks a long call's moves
      const at = (status: string): number | undefined => this.status[`vessel:${vesselId}`].find((e) => e.status === status)?.t
      const startS = at('mooring')
      if (startS === undefined || startS > time) return []
      // mooring takes no time in the instant and off berth modes: she is alongside as soon as she is berthed
      return [{ vesselId, startS, alongsideS: Math.min(startS + inS, at('berthed') ?? Infinity) }]
    })
  }

  private firstMoveSeen(list: StatusEntry[], upTo: number): number | null {
    for (let i = 0; i <= upTo; i++) {
      const m = list[i].firstMoveS
      if (m !== null && m !== undefined) return m
    }
    return null
  }

  /** A vessel's moves done and total as the engine last reported them by `time` (#427: the working label), null before any report. */
  vesselMoves(id: string, time: number): MovesCount | null {
    const list = this.status[`vessel:${id}`] ?? []
    for (let i = lastAtOrBefore(list, time, (e) => e.t); i >= 0; i--) {
      const m = list[i].moves
      if (m) return m
    }
    return null
  }

  /** Where a vessel is at `time`: at anchorage offshore, sailing in, alongside, sailing out (`vesselPassage.ts`), or null (not arrived / departed). */
  vesselPlacement(id: string, time: number): VesselPlacement | null {
    const list = this.status[`vessel:${id}`] ?? []
    const i = lastAtOrBefore(list, time, (e) => e.t)
    if (i < 0) return null
    const { status, berthX, t } = list[i]
    if (ON_QUAY.has(status) && berthX !== null && berthX !== undefined) {
      if (status === 'berthed') return { x: berthX, zOffset: 0, status, lines: 1, yaw: 0 }
      const { mooringS, unmooringS } = this.config.quay
      const anchored = list[i - 1]?.status === 'at-anchorage' && list[i - 1].t < t ? this.anchoragePlacement(id) : null
      const p =
        status === 'mooring'
          ? mooringPose(berthX, time - t, mooringS, anchored && { x: anchored.x, z: anchored.zOffset })
          : unmooringPose(berthX, time - t, unmooringS)
      return { x: p.x, zOffset: p.z, status, lines: p.lines, yaw: p.yaw }
    }
    if (status === 'at-anchorage') return this.anchoragePlacement(id, status)
    return null
  }

  private anchoragePlacement(id: string, status = 'at-anchorage'): VesselPlacement {
    const x = ANCHORAGE_X - (this.anchorageSlot[id] % 4) * ANCHORAGE_SPACING_M
    return { x, zOffset: ANCHORAGE_Z - Math.floor(this.anchorageSlot[id] / 4) * 120, status, lines: 0, yaw: 0 }
  }

  vesselVisible(id: string, time: number): boolean {
    return this.vesselPlacement(id, time) !== null
  }

  /** Custody changes as appended (#250): box index and the time of the entry. Entries are never dropped (a few bytes each). */
  private readonly logT: number[] = []
  private readonly logBox: number[] = []
  /** Log positions in time order (merged lazily: entries mostly arrive in time order). */
  private logSorted: number[] = []
  private idIndex = new Map<string, number>()
  private idIndexed = 0

  /** Index of a box in `containerIds`. */
  containerIndexOf(id: string): number {
    for (; this.idIndexed < this.containerIds.length; this.idIndexed++) this.idIndex.set(this.containerIds[this.idIndexed], this.idIndexed)
    return this.idIndex.get(id) ?? -1
  }

  /** How many custody changes the model has been given; pass it back to `custodyChangesSince`. */
  custodyLogLength(): number {
    return this.logT.length
  }

  /**
   * Boxes (indexes into `containerIds`) whose custody changed in `(t0, t1]`, plus those whose entry was appended after
   * log position `seq` with a time up to `t1` (it arrived late, after the display had passed it). A box is listed once.
   */
  custodyChanges(t0: number, t1: number, seq: number): number[] {
    const out = new Set<number>()
    if (this.logSorted.length < this.logT.length) {
      const fresh: number[] = []
      for (let i = this.logSorted.length; i < this.logT.length; i++) fresh.push(i)
      this.logSorted = this.logSorted.concat(fresh).sort((a, b) => this.logT[a] - this.logT[b] || a - b)
    }
    const sorted = this.logSorted
    let lo = 0
    let hi = sorted.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.logT[sorted[mid]] <= t0) lo = mid + 1
      else hi = mid
    }
    for (let k = lo; k < sorted.length && this.logT[sorted[k]] <= t1; k++) out.add(this.logBox[sorted[k]])
    for (let i = seq; i < this.logT.length; i++) if (this.logT[i] <= t1) out.add(this.logBox[i])
    return [...out]
  }

  /** Set by `containerPose`: 0 = the box may be moving (carried, on a truck), 1 = at rest until its custody changes, 2 = on a vessel (`poseVessel`), at rest until that vessel's placement changes. */
  poseRest: 0 | 1 | 2 = 0
  poseVessel = ''
  /** Set by `containerPose` with the custody owner it posed from (null when the box has no custody yet): the renderer reads it instead of a second `custodyAt` lookup (#257). */
  poseOwner: CustodyRef | null = null

  /** Poses of stacked boxes by `${slotId}|${size}|${baseY}` (read-only; shared between frames; a slot id is reused over a different stack later). */
  private readonly yardPoses = new Map<string, ContainerPose>()
  private readonly vesselSlotCells = new Map<string, ReturnType<typeof parseVesselSlotId>>()

  /**
   * What the colour modes need about a box at `time` (#130). `timeBased` also resolves the transit status and the dwell
   * (a walk over the box's custody records); the other modes only read its stored properties.
   */
  colourSubjectAt(containerId: string, time: number, timeBased: boolean): ColourSubject {
    const d = this.containerDetail[containerId]
    const line = this.containerLine[containerId]
    let props = d?.props
    if (!props) {
      const imp = this.prefillImports.get(containerId)
      if (imp && d) props = d.props = imp.props
    }
    const full = d?.laden ?? true
    const list = this.custody[containerId] ?? []
    if (timeBased && list.length > 0) {
      this.colourT = time
      return subjectOfBox({ line, full, props, yardSince: d?.yardSince, custody: list[list.length - 1].owner, custodyHistory: list as unknown as ContainerState['custodyHistory'] }, this.colourWorld, time, { vessels: this.vesselIdSet })
    }
    const onCall = (c: { kind: string; id?: string } | undefined): boolean => c?.kind === 'vessel' && c.id !== undefined && this.vesselIdSet.has(c.id)
    return {
      line,
      full,
      ...(props ? { isoType: props.isoType, pod: props.pod, weightClass: props.weightClass, direction: props.direction, plannedDepartureS: props.plannedDepartureS, cameBy: cameBy(props), leavesBy: leavesBy(props, full) } : { isoType: d?.isoType }),
      onCall: props ? onCall(props.inbound) || onCall(props.outbound) : false,
    }
  }

  isReefer(containerId: string): boolean {
    return this.containerDetail[containerId]?.isoType[2] === 'R'
  }

  custodyAt(containerId: string, time: number): CustodyRef | null {
    const list = this.custody[containerId] ?? []
    const i = lastAtOrBefore(list, time, (e) => e.t)
    return i < 0 ? null : list[i].owner
  }

  /** Centre of a container at `time`, or null if it is not in the scene. */
  containerCentre(containerId: string, time: number): Vec3 | null {
    const pose = this.containerPose(containerId, time)
    return pose && { x: pose.x, y: pose.y, z: pose.z }
  }

  /** Centre and yaw of a container at `time`, or null if it is not in the scene. */
  containerPose(containerId: string, time: number): ContainerPose | null {
    const list = this.custody[containerId] ?? []
    const i = lastAtOrBefore(list, time, (e) => e.t)
    this.poseRest = 1 // no custody yet: its first entry is in the change log
    this.poseOwner = null
    if (i < 0) return null
    const entry = list[i]
    this.poseOwner = entry.owner
    const dims = CONTAINER_DIMS[this.containerSize[containerId]]
    const { kind, id } = entry.owner
    const alongZ = Math.PI / 2
    this.poseRest = kind === 'shc' || kind === 'asc' || kind === 'sts' || kind === 'truck' || kind === 'wagon' || kind === 'stacker' ? 0 : 1
    if (kind === 'shc') {
      const p = this.shcPose(id, time)
      const dx = entry.dx ?? 0
      return { x: p.x + dx * Math.cos(p.yaw), y: p.lift + dims.height / 2, z: p.z - dx * Math.sin(p.yaw), yaw: p.yaw, carriedBy: id }
    }
    if (kind === 'external') return null
    if (kind === 'wagon') {
      const place = parseWagonPlaceId(id)
      const offset = this.trainOffset(place.trainId, time)
      if (offset === null || !this.rail) return null
      return { ...this.onTrack(wagonPlaceX(this.rail, place, this.containerSize[containerId]) + offset, this.trainTrackZ(place.trainId)), y: (entry.baseY ?? 0) + dims.height / 2 }
    }
    if (kind === 'stacker') {
      if (this.rail?.gantries) {
        const { box, turnRad, lift } = this.gantryPose(id, time)
        return { x: box.x, y: lift + dims.height / 2, z: box.z, yaw: box.yaw + turnRad, carriedBy: id }
      }
      const p = this.stackerPose(id, time)
      const ahead = STACKER_BOX_AHEAD_M + p.reach
      return { x: p.x + Math.cos(p.yaw) * ahead, y: p.lift + dims.height / 2, z: p.z - Math.sin(p.yaw) * ahead, yaw: p.yaw + alongZ, carriedBy: id }
    }
    if (kind === 'truck') {
      const p = this.truckPose(id, time)
      return p.visible ? { x: p.x, y: (p.y ?? 0) + TRUCK_DECK_M + dims.height / 2, z: p.z, yaw: p.yaw + Math.PI } : null // doors at the rear, away from the cab
    }
    if (kind === 'wtpPad') {
      const pad = blockPadPlace(this.config, id)
      return pad ? { x: pad.x, y: dims.height / 2, z: pad.z, yaw: pad.blockId === RAIL_ROW_ID ? 0 : alongZ } : null
    }
    if (kind === 'asc') {
      const p = this.ascPose(id, time)
      return { x: p.x, y: p.hoistY + dims.height / 2, z: p.z, yaw: alongZ, carriedBy: id }
    }
    if (kind === 'yardSlot') {
      // A stacked box never moves: its pose is parsed once per slot, size and base (tens of thousands of boxes are posed every frame).
      const size = this.containerSize[containerId]
      const base = entry.baseY
      if (base === undefined) throw new Error(`Yard box ${containerId} in ${id} has no base height (custody change without baseY)`)
      const cacheKey = `${id}|${size}|${base}|${this.isReefer(containerId)}`
      const hit = this.yardPoses.get(cacheKey)
      if (hit) return hit
      const cell = parseYardSlotId(id)
      const block = this.blocks[cell.blockId]
      if (!block) return null
      const pose: ContainerPose = {
        x: rowX(block, cell.row),
        y: base + dims.height / 2,
        z: slotZ(block, cell.bay, boxSpan(size)),
        yaw: this.isReefer(containerId) && facesQuay(block, cell.bay) ? -alongZ : alongZ,
        yard: true,
      }
      this.yardPoses.set(cacheKey, pose)
      return pose
    }
    if (kind === 'vesselSlot') {
      let slot = this.vesselSlotCells.get(id)
      if (!slot) this.vesselSlotCells.set(id, (slot = parseVesselSlotId(id)))
      this.poseRest = 2
      this.poseVessel = slot.vesselId
      const placement = this.vesselPlacement(slot.vesselId, time)
      if (!placement) return null
      const spec = this.specs[slot.vesselId]
      const c = slotCentre(spec, placement.x, slot, this.containerSize[containerId])
      return { ...turnedAboard(placement, spec, c.x, c.z + placement.zOffset), y: c.y, yaw: placement.yaw }
    }
    if (kind === 'sts') {
      const pose = this.stsPose(id, time)
      return { x: pose.gantryX + (entry.dx ?? 0), y: pose.hoistY - dims.height / 2, z: pose.trolleyZ, yaw: 0 }
    }
    // Ground position "<stsId>-GP<n>" (1-based lane), with "a" or "f" for one half of the lane.
    const lane = parseInt(id.slice(id.lastIndexOf('GP') + 2), 10) - 1
    const { layout } = this.config
    return {
      x: entry.x ?? 0,
      y: dims.height / 2,
      z: layout.stsGroundLaneZ0M + lane * layout.stsGroundLaneSpacingM,
      yaw: 0,
    }
  }

  /**
   * Where the camera should look for an entity id: a container, STS, SHC, ASC, vessel, truck, yard block, transfer stall
   * (`<block>-TS<n>` or `stalls:<block>` for the block's first), truck place (`TH<n>`, `stalls:TH`), ground pad, `holding` / `H<n>` (holding positions) or the `gate`. Null for an unknown id, and for a truck that has left.
   */
  entityCentre(id: string, time: number): Vec3 | null {
    if (this.containerSize[id]) return this.containerCentre(id, time)
    if (this.hatchSpecs[id]) return this.hatchPanelPose(id, time)
    if (this.initialShc[id]) {
      const p = this.shcPose(id, time)
      return { x: p.x, y: 3, z: p.z }
    }
    if (this.initialAsc[id]) {
      const p = this.ascPose(id, time)
      return { x: p.x, y: 6, z: p.z }
    }
    if (this.stackerIds.includes(id)) {
      if (this.rail?.gantries) return { ...this.gantryPose(id, time).box, y: 8 }
      const p = this.stackerPose(id, time)
      return { x: p.x, y: 3, z: p.z }
    }
    const train = this.rail && /^TRAIN\d+$/.test(id) ? this.trainOffset(id, time) : null
    // a train is as long as the yard is wide: aim at its middle
    if (this.rail && typeof train === 'number') return { ...this.onTrack(this.rail.trainX0 + this.rail.trainM / 2 + train, this.trainTrackZ(id)), y: 2 }
    if (this.landside && id === 'gate') return { x: this.landside.gate.queueX + 20, y: 3, z: this.landside.gate.kioskZ }
    if (this.landside && id.startsWith('stalls:')) {
      const atBlock = (p: { blockId: string }): boolean => p.blockId === id.slice(7)
      const stalls = [...this.landside.stalls, ...(this.landCarriers?.pads ?? [])].filter(atBlock)
      return stalls.length ? { x: stalls[0].x, y: 3, z: stalls[0].z } : null
    }
    if (this.landside && (id === 'holding' || /^H\d+$/.test(id))) {
      // `holding` = the middle of the holding positions (TT-R16), `H<n>` one position
      const list = id === 'holding' ? this.landside.holding : this.landside.holding.filter((h) => h.id === id)
      if (list.length > 0) return { x: list.reduce((sum, h) => sum + h.x, 0) / list.length, y: 3, z: list[0].z }
    }
    const block = this.blocks[id]
    if (block) {
      const mid = (block.firstBayZ + bayZ(block, block.bays)) / 2
      return { x: block.x, y: 3, z: mid }
    }
    const stall = this.landside?.stalls.find((s) => s.id === id)
    if (stall) return { x: stall.x, y: 3, z: stall.z }
    const pad = this.pads.find((p) => p.id === id)
    if (pad) return { x: pad.x, y: 2, z: pad.z }
    if (this.truckIds.includes(id)) {
      const p = this.truckPose(id, time)
      return p.visible ? { x: p.x, y: 2, z: p.z } : null
    }
    if (this.axisSegments[id]) {
      const p = this.stsPose(id, time)
      return { x: p.gantryX, y: 20, z: 10 }
    }
    const spec = this.specs[id]
    if (spec) {
      // Not yet arrived (or departed): aim at its anchorage berth so a camera jump still works.
      const p = this.vesselPlacement(id, time) ?? this.anchoragePlacement(id)
      return { x: p.x + spec.loaM / 2, y: spec.deckHeightM, z: p.zOffset - spec.beamM / 2 }
    }
    return null
  }
}
