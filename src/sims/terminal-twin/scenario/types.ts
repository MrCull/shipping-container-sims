/**
 * Scenario config: the small, serialisable, reproducible description of a
 * run. Fixtures are JSON files of this shape, produced by the typed
 * `ScenarioBuilder`. All values are SI (metres, seconds, m/s, m/s²).
 *
 * Vessel bay plans and their containers are NOT stored here: they are
 * generated from the vessel table and the seed (`scenario/bayPlan.ts`).
 *
 * Bump SCENARIO_SCHEMA_VERSION on breaking changes and add a migration
 * (persistence ticket TT-17).
 */
import type { DecisionsConfig } from '../engine/decisions/types'
import type { AxisProfile } from '../engine/kinematics'

export const SCENARIO_SCHEMA_VERSION = 1

export type ContainerSize = '20' | '40' | '40HC'

export interface StsKinematics {
  gantry: AxisProfile
  trolley: AxisProfile
  hoistLoaded: AxisProfile
  hoistEmpty: AxisProfile
  /** Spreader twist-lock lock time (s). */
  lockS: number
  /** Spreader twist-lock unlock time (s). */
  unlockS: number
  /** Hoist and trolley together where nothing is in the way (`engine/stsOverlap.ts`). Default off: one after the other. */
  overlap?: boolean
  /** Boom raise or lower time, each way (s; #298, boom mode real). Default `DEFAULT_STS_BOOM.transitionS`. */
  boomTransitionS?: number
  /** Boom angle while working (degrees above horizontal). Default `DEFAULT_STS_BOOM.workingDeg`. */
  boomWorkingDeg?: number
  /** Boom angle when raised (stowed, degrees). Default `DEFAULT_STS_BOOM.stowedDeg`. */
  boomStowedDeg?: number
  /** A crane is "over" a vessel when its body overlaps the vessel's quay stretch widened by this on each side (m). Default `DEFAULT_STS_BOOM.clearanceMarginM`. */
  boomClearanceMarginM?: number
  /** Height of the lowered boom's underside above the quay (m; #302). Default `DEFAULT_STS_BOOM.undersideM`. */
  boomUndersideM?: number
  /** Vertical clearance the lowered boom keeps above a vessel's air draft (m; #302). Default `DEFAULT_STS_BOOM.superstructureClearanceM`. */
  boomSuperstructureClearanceM?: number
  /** May a crane gantry with its boom raised (#302)? false: a crossing of a superstructure is blocked. Default true. */
  canGantryWithBoomRaised?: boolean
}

/** [A] The Malaccamax GLB's boom hinge height (m, sidecar `geometry.boomUndersideM`): one source for the boom default and the class. */
const MALACCAMAX_BOOM_UNDERSIDE_M = 55.6

/**
 * STS boom defaults (#298). [R] transition time: external reference (BCT Poland 2024 example), not a TTI measurement.
 * [A] angles and clearance margin: assumptions until verified.
 */
export const DEFAULT_STS_BOOM = {
  /** [R] Raise or lower, each way (s). */
  transitionS: 150,
  /** [A] Working angle (degrees). */
  workingDeg: 0,
  /** [A] Stowed (raised) angle (degrees), the rig's limit. */
  stowedDeg: 80,
  /** [A] Clearance margin either side of a vessel's quay stretch (m). */
  clearanceMarginM: 10,
  /** [A] Lowered boom underside above the quay (m): the Malaccamax GLB's boom hinge height. */
  undersideM: MALACCAMAX_BOOM_UNDERSIDE_M,
  /** [A] Vertical clearance above a vessel's air draft (m, #302). */
  superstructureClearanceM: 2,
  /** [A] Gantry travel with the boom raised is allowed (#302). */
  canGantryWithBoomRaised: true,
} as const

/** SHC (shuttle carrier) kinematics. Drive axes are along X or Z; `lift` raises the box. */
export interface ShcKinematics {
  driveEmpty: AxisProfile
  driveLoaded: AxisProfile
  lift: AxisProfile
  /** Height the box is lifted to for travel (m, box bottom above ground). */
  liftHeightM: number
  /** Spreader twist-lock lock time (s). */
  lockS: number
  /** Spreader twist-lock unlock time (s). */
  unlockS: number
  /** Assumed turn radius (m) for cornering at speed; default `DEFAULT_SHC_CORNER`; 0 = stop at every turn. */
  cornerRadiusM?: number
  /** Lateral acceleration (m/s²) the SHC tolerates in a turn; with the radius it caps the corner speed. */
  maxLateralAccel?: number
}

export interface ShcConfig {
  id: string
  /**
   * The spreader can lift two 20 ft boxes standing end to end in one go (twin carry). Default false: the SHC takes the
   * boxes of a twin discharge one at a time. Independent of the crane's twin lift (`QuayConfig.twinLift`).
   */
  twinCarry?: boolean
}

/** ASC (automated stacking crane) kinematics: gantry along the block (Z), trolley across the rows (X), hoist (Y). */
export interface AscKinematics {
  gantry: AxisProfile
  trolley: AxisProfile
  hoistLoaded: AxisProfile
  hoistEmpty: AxisProfile
  /** Spreader twist-lock lock time (s). */
  lockS: number
  /** Spreader twist-lock unlock time (s). */
  unlockS: number
}

/**
 * A yard block, perpendicular to the quay: 8 rows across X (or `YardConfig.rows`; the
 * ASC span follows from them), `bays` 20 ft bays along Z, `tiers` high. WTP pads sit at
 * the waterside end, transfer stalls (truck handover, TT-13) at the landside end.
 */
export interface BlockConfig {
  id: string
  /** Centre of the block along the quay (m, X axis). */
  x: number
  /** WTP pads at the block's waterside end, in each row of them (`ApronLayout.padRows`; builder default 5). */
  wtpPads: number
  /** 20 ft bays along the block (default 20). */
  bays?: number
  /** Maximum stack height (default 5). */
  tiers?: number
  /** Transfer stalls at the landside end (default 5; used by TT-13). */
  transferStalls?: number
  /**
   * Rows (from 1, counted across X like the yard's other row numbers) with reefer plugs (R19). Reefers are only
   * allocated to these rows, at most `REEFER_MAX_TIERS` high. Default none: a block without powered rows takes no
   * reefer. The TTI preset values are unverified (`knowledge-base/dk_ops__tti_algeciras_operations.md`).
   */
  poweredRows?: number[]
  /**
   * Reefer racks, counted from the truck end: each stands between two 40 ft bays, takes `RACK_GAP_M` of the block's length and
   * serves the boxes on either side. Only reefers stand there, at most `REEFER_MAX_TIERS` high, and reefers stand nowhere else
   * in the block. Default 0. Not together with `poweredRows`.
   */
  reeferRacks?: number
}

/** Blocks at a fixed distance from each other, from a fixed place along the quay (m). */
export interface YardPlacement {
  /** Centre of the first block, from the quay's low-X end (north at TTI). */
  firstBlockX: number
  /** Centre to centre distance of neighbouring blocks. */
  pitchM: number
  /** Centres of the first blocks one by one, for blocks in groups (#602); more blocks than listed go on at `pitchM` past the last. */
  at?: number[]
}

export interface YardConfig {
  blocks: BlockConfig[]
  /** Rows of boxes across every block (default 8, at most 10). The yard cranes and the room for truck places grow with it (#602). */
  rows?: number
  /**
   * Where the blocks stand along the quay when the setup dialog derives them (#563); absent = evenly spaced, centred on
   * the quay, at most `BLOCK_PITCH_M` apart.
   */
  placement?: YardPlacement
  /**
   * ASCs per block (TT-08): 1 (default) or 2 sharing the block's rails
   * (waterside `<block>-ASC1`, landside `<block>-ASC2`).
   */
  ascsPerBlock?: 1 | 2
  /**
   * Yard reserve (#184): the share (0 to `MAX_YARD_RESERVE`, default 0) of every block's stacks kept free of
   * pre-fill and discharge placement, so rehandles always have somewhere to go. Only rehandles may use
   * a reserved stack (once they do, it holds boxes like any other). 0 = no reserve, every log unchanged.
   */
  reserveShare?: number
  /**
   * Load release-ahead (#186): how many of a crane's next load boxes (in load sequence) may be retrieved to WTP pads
   * before the crane's discharge is done (integer 0 to `MAX_LOAD_RELEASE_AHEAD`, default 0). They take no ground position.
   * 0 = loads are fetched only once their ground position is claimed, every log unchanged.
   */
  loadReleaseAhead?: number
  /**
   * Keep new boxes off a stack that is being dug out for a ship (#657, experimental): `grouped` and `nearest-wtp` then prefer any other legal
   * slot of the block, and fall back to their usual one when there is none. Absent or false = off, every log unchanged.
   */
  avoidDigs?: boolean
}

/**
 * Waterside lane-graph geometry (m). All optional; defaults in
 * `DEFAULT_APRON_LAYOUT` (engine/laneGraph.ts).
 */
export interface ApronLayout {
  /** Z of the westbound (-X) apron lane, landside of the STS backreach legs. */
  westboundZ: number
  /** Z of the eastbound (+X) apron lane. */
  eastboundZ: number
  /** Z of the clear position an SHC reverses to after a WTP drop. */
  padClearZ: number
  /** Z of the first row of SHC parking spots (#160: later rows lie further landside). */
  parkingZ: number
  /** Z of the WTP pad centres (boxes lie along Z); with more rows, of the row nearest the quay. */
  wtpZ: number
  /**
   * Rows of WTP pads in front of each block, one behind the other in the same columns (default 1). An SHC drives over the front pads
   * to the rear ones, so more than one row needs `keepClear` and boxes carried over a standing box (`STRADDLE_CARRY_M`).
   */
  padRows?: number
  /** Spacing of the pad rows along Z, centre to centre (m); read only with more than one row. */
  padRowPitchM?: number
  /** Spacing of WTP pads across a block (m). */
  padPitchM: number
  /** Spacing along X of the spine stations where SHCs enter and leave the STS lanes. */
  stationSpacingM: number
  /** Spacing of the parking rows along Z (#160). */
  parkingPitchM: number
  /** How far west of the westmost apron X (spines, pads) the parking aisle runs (#160). */
  parkingAisleOffsetM: number
  /** Distance along X from the parking aisle to the spots either side of it (#160). */
  parkingSideM: number
  /** Distance either side of a conflict point that a passing vehicle reserves. */
  zoneClearanceM: number
  /** Z of the queue area spots (TT-R12), landside of the pad clear positions. */
  queueZ: number
  /** Spacing of the spots of one queue area along X. */
  queuePitchM: number
  /**
   * How far a queue spot may lie from the STS or block it belongs to, either way along X (m); a spot with no room in reach is
   * left out (#563). Absent = every area gets all its spots, in the next room towards +X however far that is.
   */
  queueReachM?: number
  /**
   * SHCs keep the room their bodies fill (`engine/shcClearance.ts`): a trip departs only once it stays clear of every
   * other SHC's plan, and goes in and out of the STS lanes clear of standing boxes. Absent = conflict zones alone.
   */
  keepClear?: boolean
}

/**
 * SHC queue areas (TT-R12): lane-graph spots where an SHC waits when its pickup or drop-off is not ready,
 * separate from parking spots, ground positions and WTP pads. One area per STS (empty SHCs wait for work)
 * and one per block (SHCs carrying a box wait for a free WTP pad). Absent = no queue areas (the old behaviour).
 */
export interface QueueAreasConfig {
  /** Spots in the queue area near each STS (0 = none). */
  stsCapacity?: number
  /** Spots in the queue area near each block's WTP pads (0 = none). */
  blockCapacity?: number
  /**
   * Pre-dispatch lead margin (s, TT-R13; default `DEFAULT_PREDISPATCH_MARGIN_S`). With the `predispatch` strategy an SHC
   * is sent to a queue area when a box there is predicted ready within the SHC's travel time plus this margin.
   */
  predispatchMarginS?: number
}

/** Default pre-dispatch margin (s). */
export const DEFAULT_PREDISPATCH_MARGIN_S = 15

/** Subsystem modes: real behaviour, an "instant" stub raising the same events, or off. */
export type SubsystemMode = 'real' | 'instant' | 'off'

export interface SubsystemModes {
  /**
   * STS cranes (V11-10; default real when STS cranes exist). instant: every crane motion, lock and unlock takes
   * zero time and raises the same events; off: no crane work, vessels berth and leave with their cargo.
   */
  quay?: SubsystemMode
  /**
   * Berth allocation (V11-10; default real). instant: zero mooring and unmooring time; off: no `berthAllocation`
   * decision, each vessel takes the leftmost free stretch (first fit) at once.
   */
  berth?: SubsystemMode
  /**
   * The yard as a whole (V11-10; default real when blocks exist). instant: the ASC runs instant (unless set
   * explicitly); off: no yard (ASC and landside off, boxes stay on the pads).
   */
  yard?: SubsystemMode
  /** SHC horizontal transport (default real when SHCs are configured). */
  shc?: SubsystemMode
  /** ASC yard cranes (default real when SHCs and blocks exist). */
  asc?: SubsystemMode
  /** Landside: trucks, gate and transfer stalls (TT-13; default real when `landside` is configured and a block has stalls). */
  landside?: SubsystemMode
  /**
   * STS booms (#298; default off). real: booms raise before a vessel moors or unmoors under them, stay up while the
   * crane is idle and lower before its first move on a vessel; off: every boom stays at the working angle, no boom
   * motion and no gating (every log unchanged).
   */
  boom?: BoomMode
}

/** STS boom subsystem mode (#298). */
export type BoomMode = 'real' | 'off'

/** STS size class (#303); sets the crane's lift height, outreach and boom underside. */
export type StsCraneClass = 'malaccamax' | 'super-post-panamax'

export interface StsCraneClassSpec {
  label: string
  /** Lift height above the rail (m): the hoist never goes higher. */
  liftHeightM: number
  /** Outreach from the waterside rail (m): the trolley never goes further seaward. */
  outreachM: number
  /** Container rows covered (published). */
  rows: number
  /** Backreach behind the landside rail (m; sidecar `geometry.backreachM`): where the trolley parks before a raise. */
  backreachM: number
  /** Lowered boom underside above the quay (m): the GLB's boom hinge height (sidecar `geometry.boomUndersideM`). */
  boomUndersideM: number
}

/**
 * STS classes (#303). [V] lift, outreach and rows: knowledge-base/dk_equipment__tti_algeciras_sts_cranes.md section 1
 * (TTI cranes 101 to 103 Super Post-Panamax, 104 to 108 Malaccamax). [A] boom underside: the GLB hinge heights.
 */
export const STS_CRANE_CLASSES: Record<StsCraneClass, StsCraneClassSpec> = {
  malaccamax: { label: 'Malaccamax', liftHeightM: 52, outreachM: 68, rows: 25, boomUndersideM: MALACCAMAX_BOOM_UNDERSIDE_M, backreachM: 18 },
  'super-post-panamax': { label: 'Super Post-Panamax', liftHeightM: 43, outreachM: 65, rows: 24, boomUndersideM: 46.6, backreachM: 18 },
}

/** STS class when a crane config names none. */
export const DEFAULT_STS_CRANE_CLASS: StsCraneClass = 'malaccamax'

/** STS cranes are listed in rail order (ascending `gantryX`); they never pass each other. */
export interface StsConfig {
  id: string
  /** Initial gantry position along the quay (m, X axis). */
  gantryX: number
  /** Number of STS ground positions (lanes) under the crane. */
  groundPositions: number
  /** Size class (#303). Default `DEFAULT_STS_CRANE_CLASS`. */
  craneClass?: StsCraneClass
  /** Lift height above the rail (m). Default: the class's. */
  liftHeightM?: number
  /** Outreach from the waterside rail (m). Default: the class's. */
  outreachM?: number
  /** The crane can release the two boxes of a twin lift separately, so in two lanes; needs `quay.twinSeparateLanes` too. */
  twinSeparateLanes?: boolean
}

/** Vessel size classes, smallest first (dimensions in `VESSEL_CLASSES`, `vesselClasses.ts`). */
export type VesselSizeClass = 'feeder' | 'feedermax' | 'panamax' | 'neo-panamax' | 'ulcv'

/** Relative weights (any non-negative numbers; normalised when drawn). */
export type Weights<K extends string> = Partial<Record<K, number>>

/**
 * One vessel call (a row of the setup dialog's vessel table). Its bay plan
 * (slots and discharge boxes) is generated from it and the scenario seed when
 * the simulation starts. The berth position and the STS cranes are chosen by
 * the berth-allocation and crane-split decision points.
 */
export interface VesselConfig {
  id: string
  name: string
  /**
   * Operator (a key of `LINE_OWNER_PREFIX`): picks the hull livery. Optional;
   * without it the line is read from the name's style (`vesselLine`). The engine ignores it.
   */
  line?: string
  /** Arrival at the port (s from scenario start). The vessel berths, or waits at anchorage. */
  arrivalS: number
  sizeClass: VesselSizeClass
  /** Boxes discharged here (real boxes in the bay plan). */
  discharge: number
  /** Export boxes to load here (slots reserved in the bay plan; loading comes in TT-10). */
  load: number
  /** Transshipment boxes to load here (slots reserved in the bay plan). */
  transshipment: number
  /** Maximum number of STS cranes working this vessel at once. */
  maxSts: number
  /** Size mix of this vessel's discharge boxes (default: `cargo.sizeMix`). */
  sizeMix?: Weights<ContainerSize>
  /**
   * How many of the `discharge` boxes are transshipment boxes (TT-11, default 0): the rest are
   * imports. With the load flow on, each one is linked to an onward vessel that loads it.
   */
  dischargeTransshipment?: number
  /**
   * Stow the discharge boxes on deck only, as far as the deck has room (default false: shared out between hold and
   * deck in proportion to their tiers). A vessel with nothing in its hold opens no hatch (TT-R09).
   */
  deckOnly?: boolean
  /**
   * Empty containers this vessel loads (TT-11): N empties of a size and shipping line per entry.
   * Releasing the work package that carries them raises "empties required" and asks the
   * `emptyAllocation` decision point which empties in the yard go.
   */
  empties?: EmptyRequirement[]
}

/** A load requirement for empty containers of one size and shipping line. */
export interface EmptyRequirement {
  size: ContainerSize
  /** Shipping line (a key of `LINE_OWNER_PREFIX`). */
  line: string
  count: number
  /**
   * ISO type the empties must have (e.g. `22G1`, `42G1`, `45G1`; spec #106). Default: the dry-box code of `size`.
   * The `iso-type-best-position` strategy matches on it; the older strategies match on size and line.
   */
  isoType?: string
}

/** A vessel's flow mix as shares of its box moves (percent, summing to 100). */
export interface FlowMix {
  import: number
  export: number
  transshipment: number
}

/** Dwell-time distribution (s). `lognormal`: median and the sigma of the underlying normal. */
export type DwellDistribution =
  | { kind: 'fixed'; s: number }
  | { kind: 'uniform'; minS: number; maxS: number }
  | { kind: 'lognormal'; medianS: number; sigma: number }

/** Transshipment boxes dwell in the yard before they load onto their onward vessel (TT-11). */
export interface TransshipmentConfig {
  dwell: DwellDistribution
}

/** Why a box is on the terminal (spec #106). STORAGE boxes are always empty; an allocated empty becomes EXPORT. */
export type TransitDirection = 'IMPORT' | 'EXPORT' | 'TRANSSHIPMENT' | 'STORAGE'

/** The scenario's port rotation (spec #106): the service's calls in order, as UN/LOCODEs, and which one is this terminal. */
export interface PortRotation {
  /** This terminal's UN/LOCODE; must be one of `ports`. */
  terminal: string
  /** The rotation in call order (cyclic), including `terminal`. POL and POD of every box come from it. */
  ports: string[]
}

/** Laden cargo weight of one size: a lognormal around `medianKg` (sigma of the underlying normal), clipped at `maxKg`. */
export interface CargoWeightSpec {
  medianKg: number
  sigma: number
  maxKg: number
}

/** Gross-weight band limits (kg): up to `lightMaxKg` is LIGHT, up to `mediumMaxKg` MEDIUM, above it HEAVY. */
export interface WeightClassBands {
  lightMaxKg: number
  mediumMaxKg: number
}

/** Work order within a package: `as-today` (stack geometry only) or `pod-weight` (POD- and weight-aware soft preferences). */
export type VesselOrdering = 'as-today' | 'pod-weight'

/** Stow sequence policy (#174, ENGINE_VERSION 0.34.0): `tier`, the only value (see `engine/vesselOrdering.ts`). */
export type StowSequence = 'tier'

/**
 * Load stowage (spec #425, #430, ENGINE_VERSION 0.65.0): how the bay-plan generator books load boxes to cells.
 * `tier-first` (default since #448, 0.73.0) fills each bay's hold lowest tier first across every row, then the deck,
 * with twin 20s below 40s, later PODs and heavier boxes lower inside that order, empties on top. `grouped` books by profile: one size per bay section where the mix allows, POD bands with later ports
 * lower, empties on top. `round-robin` is the rollback: one unit per bay in turn (the bookings of 0.64.0).
 */
export type LoadStowage = 'tier-first' | 'grouped' | 'round-robin'

/**
 * Arrival stow (#446): how an arriving vessel's later-port (ROB) boxes lie. `layered`: in every bay's hold, below this
 * port's discharge, at one level height; they raise each stack's floor (`scenario/stackFloors.ts`). `rob-bays`: whole
 * bays set aside for ROB (the 0.71.0 arrival stow).
 */
export type ArrivalStow = 'layered' | 'rob-bays'

export interface VesselPlanningConfig {
  /** Default `pod-weight` (since ENGINE_VERSION 0.25.0); `as-today` is the rollback. */
  ordering?: VesselOrdering
  /**
   * Stow sequence (#174, ENGINE_VERSION 0.34.0): the order of a bay section's moves. Only `tier` exists and it is the
   * default: discharge highest tier first across all stacks, load lowest tier first.
   */
  stowSequence?: StowSequence
  /** Load stowage (#430, #448): `tier-first` (default), `grouped` or `round-robin` (the rollbacks). See {@link LoadStowage}. */
  loadStowage?: LoadStowage
  /** Arrival stow (#446): where the ROB boxes lie. See {@link ArrivalStow}. */
  arrivalStow?: ArrivalStow
}

/**
 * Stored container properties (spec #106). Every field optional; the defaults in `scenario/containerProps.ts`
 * apply. All draws come from their own RNG stream (keyed by seed and container id), so adding or changing these
 * never moves any other draw.
 */
export interface ContainerPropsConfig {
  portRotation?: PortRotation
  /**
   * Direction of an empty box that is discharged but not transshipment: a draw over `IMPORT` (returning empty) and
   * `STORAGE` (stays as a storage empty). Other directions are set by the box's flow, not drawn.
   */
  directionMix?: Weights<TransitDirection>
  cargoWeight?: Partial<Record<ContainerSize, CargoWeightSpec>>
  weightClassBands?: WeightClassBands
  /** Expected dwell by direction, the planned departure of a box with no outbound vessel ETD or truck appointment. */
  expectedDwell?: Partial<Record<TransitDirection, DwellDistribution>>
}

/** Empty containers standing in the yard when the scenario starts (TT-11), by size and line. */
export interface EmptyPoolConfig {
  count: number
  /** Default: `cargo.sizeMix`. */
  sizeMix?: Weights<ContainerSize>
  /** Default: `cargo.lines`. */
  lines?: Weights<string>
  /** Boxes have been in the pool for a uniform 0 to this long (s, default 7 days). */
  maxAgeS?: number
}

/** The continuous quay and its berth/crane rules. */
/** Waits measured on a terminal that a crane plan adds to the nominal cycle of each lift (#423). */
export interface PlanPaceConfig {
  /** Added to every lift: ground lane choice, shuttles crossing under the crane, small gantry corrections (s). */
  liftExtraS: number
  /** Waits for boxes at the start of a load package, until its first boxes flow from the yard (s, mean). */
  loadStartS: number
  /** Wait of each load lift for its box to reach the quay (s, mean). */
  boxWaitS: number
  /** Load boxes per hour the yard and the shuttles bring to all cranes together; more cranes loading at once share it. */
  loadBoxesPerHour: number
  /** Load boxes of that supply one discharged box uses up (0 to 1): it needs the same shuttles and yard cranes. */
  dischargeLoadShare: number
  /** Added to the nominal hatch cover cycle (s). */
  hatchExtraS: number
  /** Wait for the lashing release at the first hatch cover after a bay's deck discharge (s, mean). */
  lashingWaitS: number
}

export interface QuayConfig {
  lengthM: number
  /** Minimum clear distance between two berthed vessels (m). */
  berthGapM: number
  /**
   * Berth overtaking (default off: first come, first served). When on, a waiting vessel that the
   * head of the anchorage queue blocks is asked about too, so it can take a quay stretch the head
   * does not fit in. There is no fairness guard: a large vessel can be overtaken repeatedly.
   */
  berthOvertaking?: boolean
  /** From berth allocation to all-fast: pilotage, approach and mooring (s). */
  mooringS: number
  /** From the last move to departure: unmooring (s). */
  unmooringS: number
  /** Minimum distance between the gantry centres of two neighbouring STS (m). */
  stsMinSpacingM: number
  /**
   * STS lift two 20 ft boxes of the same vessel cell together (twin-20): end to end under one spreader, never side by
   * side (that would be a tandem lift, which is not modelled). They are set down together, end to end in one lane.
   */
  twinLift: boolean
  /**
   * The terminal allows a twin lift to be set down in two lanes, one box after the other. Default false. Only cranes
   * with `StsConfig.twinSeparateLanes` do it; every other crane keeps to one lane.
   */
  twinSeparateLanes?: boolean
  /**
   * Measured pace for the crane plan's time estimates (#423). Absent = the nominal STS cycle with no waits, every log
   * unchanged. It changes predictions only: the engine never waits for a predicted time.
   */
  planPace?: PlanPaceConfig
  /** Cranes lay hatch covers clear of their neighbours' bays and start another bay when a neighbour holds them up (#563). Absent = off. */
  workAroundNeighbours?: boolean
  /** A ship waits for cranes about to come free when that gets it finished sooner than starting with fewer (#563). Absent = off. */
  waitForCranes?: boolean
}

/** How discharge boxes are generated. */
export interface CargoConfig {
  /** Shipping lines and their weights (owner prefixes from `LINE_OWNER_PREFIX`). */
  lines: Weights<string>
  sizeMix: Weights<ContainerSize>
  /** Share of empty boxes (0–1). */
  emptyShare: number
  /**
   * Share of the full boxes that are reefers (0-1, default 0), R19. Drawn per box from its container id (a hash,
   * not an RNG stream), so a share of 0 leaves every other draw, and every golden, unchanged.
   */
  reeferShare?: number
}

/**
 * How the yard starts (TT-14).
 * - `prefilled`: filled to `targetPct` of the cells with exports and transshipment boxes booked to the scenario's
 *   vessels, an empty pool and import boxes awaiting pickup, every box placed by the selected yardAllocation strategy.
 * - `warmup`: starts empty; `warmUpS` of truck and vessel activity run first and are excluded from KPIs and end conditions.
 * - `empty`: starts empty; export boxes arrive by truck during the run (needs the landside).
 * Without `yardStart` the legacy start applies (export boxes and the empty pool stacked by `planExportYard`).
 */
export type YardStartMode = 'prefilled' | 'warmup' | 'empty'

export interface YardStartConfig {
  mode: YardStartMode
  /** Pre-fill target, % of the yard's cells (default 60). */
  targetPct?: number
  /** Warm-up length (s, default 48 h). */
  warmUpS?: number
  /**
   * Pre-fill (#149): weights of the filler boxes added beyond the booked exports, transshipment boxes and the empty pool,
   * as imports awaiting a truck, exports and transshipment boxes waiting for a vessel outside the scenario. Absent = all imports.
   */
  mix?: { import: number; export: number; transshipment: number }
  /**
   * Pre-fill (#525): share of the pre-filled imports (0 to 100 %) a truck may collect from t = 0, as in a yard that has
   * been running for days; the others still have the rest of their dwell to stand. Absent = none is ready at the start.
   */
  importsReadyPct?: number
}

/** Largest yard reserve a scenario may ask for (#184). */
export const MAX_YARD_RESERVE = 0.5
export const MAX_LOAD_RELEASE_AHEAD = 20

export const DEFAULT_YARD_TARGET_PCT = 60
export const DEFAULT_WARM_UP_S = 48 * 3600

/**
 * The measured period's start (s), or null for a run measured from t = 0 (#311): the explicit
 * `measurementWarmUpS` if set (0 = none), else a `warmup` yard start's `warmUpS` (default 48 h).
 */
export function measurementWarmUpOf(config: Pick<ScenarioConfig, 'measurementWarmUpS' | 'yardStart'>): number | null {
  if (config.measurementWarmUpS !== undefined) return config.measurementWarmUpS > 0 ? config.measurementWarmUpS : null
  return config.yardStart?.mode === 'warmup' ? (config.yardStart.warmUpS ?? DEFAULT_WARM_UP_S) : null
}

export interface EndConditions {
  /** End when this many vessels have departed. */
  vesselsCompleted?: number
  /** End at this sim time (s). */
  simDurationS?: number
  /** End when this many productive moves are done. */
  moves?: number
}

export interface LayoutConfig {
  /**
   * Z of the first STS ground lane (m, yard side positive): between the crane's legs, or behind its landside rail (under
   * the backreach, as at TTI). Behind the rail, hatch covers go between the legs.
   */
  stsGroundLaneZ0M: number
  stsGroundLaneSpacingM: number
  /** Spreader travel height for trolley moves (m). */
  stsSafeHoistM: number
  /** Back-off (s) before an STS whose ground-position reply was null asks again (default 30; 0 = only wake on a freed position). */
  stsGroundRetryS?: number
}

/** Where a scenario stands in the terminal catalogue (`terminals/catalogue.ts`). */
export interface ScenarioSite {
  terminalId: string
  versionId: string
  dayId: string
}

export interface ScenarioConfig {
  schemaVersion: typeof SCENARIO_SCHEMA_VERSION
  name: string
  description: string
  seed: number
  /** ISO date-time of sim t = 0. */
  startDateTime: string
  quay: QuayConfig
  layout: LayoutConfig
  kinematics: { sts: StsKinematics; shc?: ShcKinematics; asc?: AscKinematics }
  /** ± % random variation applied to each move's duration (0 = none). */
  moveVariationPct: number
  /** STS cranes in rail order. */
  sts: StsConfig[]
  /** Vessel calls (the vessel table). */
  vessels: VesselConfig[]
  cargo: CargoConfig
  endConditions: EndConditions
  /** SHC fleet (TT-05). Absent or empty = no horizontal transport. */
  shcs?: ShcConfig[]
  /** Yard blocks: WTP pads, stacks and an ASC each (TT-05, TT-06). */
  yard?: YardConfig
  /** How the yard starts (TT-14); optional (legacy start). */
  yardStart?: YardStartConfig
  /**
   * Measurement warm-up (s, #311), for any yard start: at this time `WarmUpEnded` restarts the KPIs and the
   * end-condition counters, so the start-up transient is not measured. Absent: none, unless `yardStart.mode` is
   * `warmup` (which means `warmUpS`). Set together with a yard warm-up, this one wins (validation warns). 0 = none.
   */
  measurementWarmUpS?: number
  /** Waterside lane-graph geometry overrides. */
  apron?: Partial<ApronLayout>
  /** SHC queue areas near each STS and each block's WTP pads (TT-R12); optional (none). */
  queueAreas?: QueueAreasConfig
  /** ± % random variation of each SHC trip (driver variability; 0 = none). */
  driverVariabilityPct?: number
  /** Subsystem modes (overridable with `SimulationOptions.subsystems`). */
  subsystems?: SubsystemModes
  /** Decision points: async mode, strategy per decision point, latency injection (optional; defaults apply). */
  decisions?: DecisionsConfig
  /**
   * How the UI displays this scenario (optional; the engine ignores it). Units
   * are display-only: every value in this config stays SI whatever is chosen.
   */
  display?: DisplaySettings
  /** Transshipment dwell (TT-11); optional (default `DEFAULT_TRANSSHIPMENT`). */
  transshipment?: TransshipmentConfig
  /** Empty pool pre-filled into the yard (TT-11); optional. */
  emptyPool?: EmptyPoolConfig
  /** Stored container properties: port rotation, direction mix, cargo weights, weight classes, expected dwell (spec #106); optional. */
  containerProps?: ContainerPropsConfig
  /**
   * Share (0-1, default 0) of each vessel's bays set aside as ROB (remain on board) bays (spec #106): display-only
   * boxes for later ports, never worked here. Which bays come from the property RNG stream (`scenario/robBays.ts`).
   */
  robBayFraction?: number
  /** Fill level (0-1, default 0.7) of the ROB bays: share of their hold and deck cells that hold a box. */
  robFill?: number
  /**
   * Arrival stow (spec #134, #148): target share (0-1) of a vessel's cells that hold a box on arrival (discharge boxes
   * plus ROB boxes). Absent = none: the vessel carries its discharge boxes only, plus whatever `robBayFraction` adds.
   * With it, `scenario/robBays.ts` sets aside as many extra ROB bays as the vessel's own box counts leave room for,
   * so a small call still looks like a normally stowed ship. Presets set it; fixtures keep their exact boxes.
   */
  arrivalFill?: number
  /** Work packages (TT-10); optional. */
  workPackages?: { releaseAhead?: number }
  /** Vessel Planning options (spec #106); optional. */
  vesselPlanning?: VesselPlanningConfig
  /**
   * Empty allocation options (spec #106); optional. `matchLine: true` restricts the `iso-type-best-position`
   * strategy to empties of the requesting line (default false: any line's empty of the right ISO type may go).
   */
  emptyAllocation?: { matchLine?: boolean }
  /**
   * Hatch covers (TT-R09); optional. Panel counts, sizes and weights come from the vessel class
   * (`VESSEL_CLASSES[...].hatch`); these override the timings and the laydown stack limit for every class.
   * `enabled: false` leaves the hatch covers out (no hatch moves, the old discharge-then-load work order).
   */
  hatch?: HatchConfig
  /** KPI bucket clock (optional; defaults come from `startDateTime`, see `engine/kpi/clock.ts`). */
  kpi?: KpiClockConfig
  /** Container trains (#564); absent = none. */
  rail?: RailConfig
  /** Landside: external trucks, gate and transfer stalls (TT-13); optional (no trucks without it). */
  landside?: LandsideConfig
  /** The terminal, version and day it is: picks the scenery. The engine ignores it. Absent = a test bench, a hand-made config or an older save. */
  site?: ScenarioSite
}

/** Scenario-level hatch cover settings (TT-R09). All optional; the vessel class supplies the defaults. */
export interface HatchConfig {
  /** Default true. */
  enabled?: boolean
  /** Lashing release delay (s) once the deck boxes above a hatch panel are gone. */
  lashingReleaseS?: number
  /** Securing time (s) of a replaced panel. */
  lashingSecureS?: number
  /** STS cycle time of one hatch move (s). */
  cycleS?: number
  /** Panels per laydown stack. */
  laydownStackLimit?: number
  /**
   * Lashing teams of each vessel (#661), 1 or more: they share the release and the securing of all its panels, one panel
   * per team at a time, oldest first. Absent = as many as needed, every log unchanged.
   */
  lashingTeams?: number
}

/** A truck's transaction: one drop or pick, or `dual` (drop an export and pick an import in one visit). */
export type TruckTransactionKind = 'dropExport' | 'pickImport' | 'dropEmpty' | 'pickEmpty' | 'dual'

/** Gate: lanes and their processing times. The out-of-gauge (OOG) lane is drawn but never used. */
export interface GateConfig {
  /** Inbound lanes (default 4). */
  inLanes: number
  /** Outbound lanes (default 4). */
  outLanes: number
  /** Mean processing time of an inbound truck at its lane (s, default 40). */
  inProcessingS: number
  /** Mean processing time of an outbound truck at its lane (s, default 20). */
  outProcessingS: number
  /** ± % random variation of each processing time (default 0). */
  processingVariationPct?: number
  /** Draw the (unused) out-of-gauge lane (default true). */
  oogLane?: boolean
  /**
   * Where the outbound lanes stand (#601): beside the inbound ones (default; trucks turn round at the end of the road and drive back), or at
   * the far end of the truck road, past the last block (one road, one way). Without effect while trucks are served beside the gate (`handover`).
   */
  outAt?: 'entrance' | 'far-end'
  /**
   * The end of the truck road the gate stands at (#602): beside the first block (`low-x`, default) or beyond the last one (`high-x`).
   * `high-x` mirrors the whole road, so trucks keep right on it, where they keep left with `low-x`. Without effect with `handover`.
   */
  end?: 'low-x' | 'high-x'
  /** From the nearest block's truck places to the gate lanes (m); absent = as near as the holding positions allow. */
  distanceM?: number
  /** From the head of the queue before the gate to where trucks appear (m); absent = 228. A road that crosses other ground there starts nearer. */
  runupM?: number
}

/** Truck arrivals earlier than the vessel's ETA by `minBeforeEtaS` to `maxBeforeEtaS` may deliver its exports. */
export interface ExportWindow {
  minBeforeEtaS: number
  maxBeforeEtaS: number
}

/** A truck that arrives at a fixed time (fixtures and tests), in addition to the hourly profile. */
export interface ScriptedTruck {
  atS: number
  transaction: TruckTransactionKind
}

/** Demand multiplier for the windows that overlap `[fromS, toS)` (sim seconds): how a peak is expressed. */
export interface BunchingSpan {
  fromS: number
  toS: number
  factor: number
}

/**
 * Truck appointment system (TT-R15). When present, trucks arrive against booked windows instead of the raw Poisson
 * process: demand per window follows `hourlyProfile` x `bunching`, bookings stop at the window's cap, arrivals are spread
 * uniformly inside the window. With `maxEarlyS`, `maxLateS` or `noShowProbability` (#658) the drivers do not all keep to that. No ANPR.
 */
export interface AppointmentConfig {
  /** Window length (s, default 1800). */
  windowS?: number
  /** Extra cap on bookings per window; the cap is also limited by gate and transfer stall capacity. */
  maxPerWindow?: number
  /** A truck whose window is full gets the nearest window with room, at most this far away (s); absent = it is turned away. */
  moveWithinS?: number
  /** [A] Mean time a truck occupies a transfer stall (s, default 300): sets the stall capacity per window. */
  stallServiceS?: number
  /** Windows whose demand is multiplied (a peak is bunched bookings). */
  bunching?: BunchingSpan[]
  /** How long to book ahead (s; default the run's `simDurationS` plus warm-up, else 24 h). */
  horizonS?: number
  /**
   * [A] How far drivers stray from their booking (#658): each comes up to `maxEarlyS` before or `maxLateS` after the time the plan gives it (whole
   * seconds, every one as likely). A driver stays away altogether with `noShowProbability` (0 to 1). All 0 by default: every log unchanged.
   * Made-up numbers, not observed ones.
   */
  maxEarlyS?: number
  maxLateS?: number
  noShowProbability?: number
  /** True when the numbers come from the TTI research and are not publicly verified. */
  unverified?: boolean
}

/** What happens to a truck at the gate when no stall can take it and every holding position is full (TT-R16). */
export type HoldingOverflowPolicy = 'wait-outside'

/**
 * Stall admission and holding (TT-R16). With this set, the gate admits the truck at the head of the queue only when a
 * transfer stall can take it (the stall is reserved before the truck is sent) or a holding position is free; an
 * admitted truck without a stall waits in a holding position; with holding full the truck waits outside the gate.
 * Absent = the truck is processed whenever a lane is free and waits at the kiosk for a stall (the older behaviour).
 */
export interface HoldingConfig {
  /** Dedicated holding positions on spurs of the inbound road, clear of roads, junctions and gate exits. */
  positions: number
  /** Overflow procedure when holding is full (default and only policy: the truck waits outside the gate). */
  overflow?: HoldingOverflowPolicy
  /** True when the numbers come from the TTI research and are not publicly verified. */
  unverified?: boolean
}

export interface LandsideConfig {
  /** Trucks arriving per hour for each clock hour 0–23 (Poisson arrivals); the clock comes from `kpi.startTimeOfDayS`. */
  hourlyProfile: number[]
  /** Transaction weights (normalised over the transactions the yard can serve when the truck arrives). */
  mix: Weights<TruckTransactionKind>
  /** How long an import box stands in the yard before a truck may collect it (default lognormal, median 3 days). */
  importDwell: DwellDistribution
  /** When a truck may deliver an export box for a vessel (default 1–5 days before its ETA). */
  exportWindow: ExportWindow
  /**
   * Trucks bring exports for ships that call after the simulated day (#525): the box is stored in the yard and booked to no
   * vessel of the run, so the vessels' loads stay as planned. With an empty or warm-up yard start the boxes booked to the
   * run's vessels still come first. Absent = exports only for the run's vessels, inside `exportWindow`.
   */
  exportsForLaterCalls?: boolean
  gate: GateConfig
  /** Truck drive profile along the landside roads (default 8 m/s). */
  drive?: AxisProfile
  /** Trucks that arrive at fixed times. */
  scripted?: ScriptedTruck[]
  /** Appointment windows replace the Poisson arrivals (TT-R15); absent = Poisson. */
  appointments?: AppointmentConfig
  /** Stall admission and holding positions (TT-R16); absent = trucks wait at the gate kiosk for a stall. */
  holding?: HoldingConfig
  /**
   * An access road (spec #134, #146): trucks come along `z` from the south (`fromX`, beyond the terminal) and turn right
   * (east, -z) into the terminal road at the gate instead of appearing on the terminal road; absent = they spawn on it.
   */
  accessRoad?: AccessRoadConfig
  /**
   * The road from the out lanes at the far end (`gate.outAt`, #601): south along `z` to `toX`, then landward to the access road,
   * where trucks join the traffic and vanish; absent = they vanish just behind the gate. No effect with the out lanes at the entrance,
   * nor when the gate leaves no room to turn on to it; `toX` moves on when the out lanes stand past it (a yard made bigger in the settings).
   */
  exitRoad?: ExitRoadConfig
  /**
   * `stepped`: past a wide gap between blocks the truck road moves towards the quay, to the ends of the shorter blocks there (#602);
   * absent = one straight road behind the longest block. Needs the gate beside the longest blocks.
   */
  truckRoad?: 'straight' | 'stepped'
  /** How a truck reverses into its transfer stall (LSTP, #455); absent = the defaults (`DEFAULT_STALL_REVERSE`). */
  stallReverse?: StallReverseConfig
  /**
   * Where trucks hand their boxes over (#577). Absent = at the block ends, under the landside ASC (`block-end`). With
   * `gate-area` every truck stands in a handover area beside the gate, and land-side shuttle carriers run the boxes to and
   * from ground pads at the landside end of the blocks (as many per block as its `transferStalls`).
   */
  handover?: HandoverConfig
}

/** Trucks served beside the gate by land-side shuttle carriers (#577). The numbers are [A]: TTI publishes none. */
export interface HandoverConfig {
  kind: 'gate-area'
  /** Truck places in the handover area. */
  places: number
  /** Shuttle carriers that serve the land side only (besides `ScenarioConfig.shcs`, which serve the ships). */
  carriers: number
  /** A block starts on a truck's box when the truck arrives at the gate, and sets it out on a pad if pads are to spare; absent = it digs once the truck is through the gate and sets the box out once the truck has its place. */
  fetchAhead?: boolean
}

/** One train a day of the timetable: clock times, seconds after midnight. A train that leaves before it arrives leaves the next day. */
export interface TrainTimes {
  arriveClockS: number
  departClockS: number
}

/**
 * How a wagon carries boxes. `flat-60`: a 60 ft flat wagon, one layer of three 20 ft lengths. `well-40`: a well wagon for
 * double-stacked trains, two 20 ft boxes or one 40 ft box at the bottom and one 40 ft box on top.
 */
export type WagonType = 'flat-60' | 'well-40'

/** Shuttle carriers run the boxes between the yard and the row beside the track: those of the truck area beside the gate (`landside.handover`). */
export interface RailShuttlesConfig {
  kind: 'shuttles'
}

/**
 * Terminal tractors with a trailer run the boxes, one a trip (#600): they back in at the block ends between the trucks, and stand in
 * a bay each beside the track, where a reach stacker lifts straight between trailer and wagon. They need trucks at the block ends
 * and the trucks' way out at the far end of their road (`gate.outAt`).
 */
export interface RailTractorsConfig {
  kind: 'tractors'
  /** Tractors, and so bays: shared out evenly over the reach stackers. */
  count: number
}

/**
 * Terminal tractors that set boxes down on cassettes, steel platforms they drive under and lift, and leave them there (#602): a
 * cassette waits for its crane alone, at the block or beside the track, while its tractor does something else. Needs `gantries`.
 */
export interface RailCassettesConfig {
  kind: 'cassettes'
  /** Cassettes, each with a stand of its own beside the track. */
  count: number
  tractors: number
}

/**
 * Rail gantries that span every track and the row of cassette stands (#602), in place of reach stackers: all on one pair of rails, so
 * none passes another. Trains use every track. The rail terminal may stand at an angle to the quay.
 */
export interface RailGantriesConfig {
  /** A point on the first track, at the end of the terminal by the gate (scene metres). */
  x: number
  z: number
  /** The tracks' angle to the quay (degrees): above 0 they come nearer to it away from the gate (with the gate at the high-X end). */
  turnDeg: number
  /** Each track's distance landside of the first (m), the first 0. */
  tracksAtM: number[]
  /** How far the tracks reach from that point, away from the gate (m), as drawn; absent = to the end of a train. */
  tracksM?: number
}

/**
 * Container trains (#564): reach stackers load and unload the wagons, and `carriers` run the boxes between them and the blocks.
 * Absent = no trains. How many trains, boxes and machines a terminal has is [A] unless its preset says otherwise.
 */
export interface RailConfig {
  /** The trains of every day. */
  timetable: TrainTimes[]
  /** Days of trains planned at the start (default 3). */
  days?: number
  wagons: number
  wagonType: WagonType
  /** Layers of boxes the lines around the terminal allow: 1 in Spain and most of western Europe. A property of the place. */
  maxStack: 1 | 2
  /** Boxes a train brings, and boxes booked on it. */
  boxesIn: number
  boxesOut: number
  /** What runs the boxes between the blocks and the track (default: the shuttle carriers). */
  carriers?: RailShuttlesConfig | RailTractorsConfig | RailCassettesConfig
  /** Ground places in the row beside the track; with shuttle carriers, and only with them. */
  rowPlaces?: number
  /** Machines that load and unload the trains: reach stackers, or the rail gantries of `gantries`. */
  stackers: number
  gantries?: RailGantriesConfig
  /** Tracks side by side (default 1). The trains here use the first; the others are drawn, with wagons that wait there. */
  tracks?: number
  /** Lifts an hour a reach stacker makes in steady work, driving between places included. */
  liftsPerHour?: number
  /** The list of booked boxes closes this long before the train arrives (s, default 2 h). */
  listClosesS?: number
  /** The train must be ready this long before it leaves (s, default 2 h). */
  readyS?: number
  /** From arrival to the first lift: the train is placed and its wagons are checked (s, default 20 min). */
  placingS?: number
  /** From the last lift until the train is ready: wagons, locks and brakes are checked (s, default 20 min). */
  checksS?: number
  /** A worker locks or unlocks a top box by hand (s, default 60). */
  connectorS?: number
  /** Where the trains come from and go to, for their name on screen. */
  place?: string
  /** Marks numbers that no source confirms. */
  unverified?: boolean
}

/**
 * The reverse into a transfer stall (#455, all [A]): the truck drives `setupM` past its stall's junction on the inbound
 * road, pauses `alignPauseS` to line up, then backs in at `reverseSpeedMps`.
 */
export interface StallReverseConfig {
  /** Distance of the set-up point east of the stall's junction (m, default 15). */
  setupM?: number
  /** Top speed while backing in (m/s, default 2). */
  reverseSpeedMps?: number
  /** Pause at the set-up point to line up (s, default 10). */
  alignPauseS?: number
}

/** Where the trucks' access road runs (scene metres: +x south along the quay, +z landward). */
export interface AccessRoadConfig {
  /** Z of the road's centre line. */
  z: number
  /** X where trucks enter it (south of the terminal). */
  fromX: number
}

/** Where the trucks' way out runs behind the out lanes at the far end of the terminal (scene metres). */
export interface ExitRoadConfig {
  /** Z of the road's centre line along the terminal. */
  z: number
  /** X where it turns landward. */
  toX: number
}

/** Where the scenario clock sits, so hour and shift buckets line up with the clock the user sees. */
export interface KpiClockConfig {
  /** Seconds since clock midnight at sim t = 0 (default: `startDateTime`'s UTC time of day). */
  startTimeOfDayS?: number
  /** Clock hour (0-23) at which shift 1 of 3 starts (default 6: 06-14, 14-22, 22-06). */
  shiftStartHour?: number
}

export type UnitSystem = 'metric' | 'imperial'

/** Locale (Intl formatting) and unit system for the UI. */
export interface DisplaySettings {
  /** BCP 47 locale tag, e.g. "en-GB". */
  locale: string
  units: UnitSystem
}
