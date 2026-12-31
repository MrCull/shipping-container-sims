/**
 * A terminal as data (#594): the terminal, its versions, and the scenarios (days) of each version. A version holds the
 * layout, everything that stays put when the ships change; a day holds what comes and goes on it. `composeDay.ts` puts
 * the two together into the `ScenarioConfig` the engine reads. Types only, no THREE; how a terminal looks is `looks.ts`.
 */
import type { MessageKey } from '../i18n/messages'
import type { AccessRoadConfig, AppointmentConfig, ApronLayout, ContainerSize, EmptyPoolConfig, ExitRoadConfig, GateConfig, HoldingConfig, LayoutConfig, PlanPaceConfig, PortRotation, RailConfig, StsCraneClass, TrainTimes, VesselConfig, Weights, YardPlacement, YardStartConfig } from '../scenario/types'

interface HoistPace {
  vMax: number
  accel: number
  decel: number
}

/** Quay, cranes, yard, shuttles, gate and rail equipment. A version that differs a little from another spreads its layout. */
export interface TerminalLayout {
  quayM: number
  /** First STS number: TTI numbers its cranes 101-108. */
  stsFirst: number
  sts: number
  /** STS class by crane id (#303); cranes not listed are the default class (Malaccamax). */
  stsClasses?: Record<string, StsCraneClass>
  /** STS booms raise and lower around berthing (#298, subsystem mode `boom: 'real'`); absent = off. */
  booms?: boolean
  /** Measured pace for the crane plan's time estimates (#423): see `QuayConfig.planPace`; absent = nominal cycles. */
  planPace?: PlanPaceConfig
  /** `QuayConfig.workAroundNeighbours` and `waitForCranes`. */
  cranesCooperate?: boolean
  /** Where the cranes set boxes down. */
  groundLanes: Partial<LayoutConfig>
  apron: Partial<ApronLayout>
  /** WTP pads across a block, in each row. */
  padsPerRow: number
  /** How shuttles choose a pad (`wtpPadSelection`); absent = `balanced`, which takes the row nearest the quay first. */
  padSelection?: 'balanced' | 'balanced-stack-first'
  blocks: number
  /** 20 ft bays of a block; with `blockBays` of a block added later. */
  bays: number
  /** Bays block by block, where they differ (#602); absent = `bays` everywhere. */
  blockBays?: readonly number[]
  /** Rows of boxes across a block (`YardConfig.rows`); absent = 8. */
  rows?: number
  /** Truck places at the end of each block; absent = 5. */
  truckPlaces?: number
  /** The bay count comes from a published capacity, not a layout drawing: the setup dialog says so. */
  baysDerived?: boolean
  tiers: number
  ascsPerBlock: 1 | 2
  ascHoist: { loaded: HoistPace; empty: HoistPace }
  /** Where the blocks stand along the quay (#563), and how near its crane or block an SHC waits; absent = centred on the quay. */
  yardPlacement?: YardPlacement
  /** Reefer racks of each block that has other than one (R19); absent = no racks anywhere. */
  reeferRacks?: Record<string, number>
  /** Load release-ahead (#186): see `YardConfig.loadReleaseAhead`; absent = off. */
  loadReleaseAhead?: number
  /** Yard reserve (#184, #188): see `YardConfig.reserveShare`; absent = none. */
  yardReserve?: number
  /** Every shuttle carrier of the terminal; a day says how many of them serve the trucks. */
  shuttles: number
  /** How high a carrier holds its box (m). */
  shuttleLiftM: number
  /** SHC queue areas (TT-R12). */
  queueAreas: { stsCapacity: number; blockCapacity: number }
  /** `outAt`: where trucks leave, see `GateConfig.outAt`; absent = beside the way in. */
  gate: Pick<GateConfig, 'inLanes' | 'outLanes' | 'outAt' | 'end' | 'distanceM' | 'runupM' | 'oogLane'>
  /** `stepped`: the truck road follows the ends of the blocks past a wide gap (`LandsideConfig.truckRoad`). */
  truckRoad?: 'straight' | 'stepped'
  /** Truck places beside the gate, served by shuttle carriers (#577); absent = trucks are served at the block ends. */
  truckArea?: { places: number; fetchAhead: boolean }
  /** Tracks, trains' make-up and machines (#564); needs `truckArea`, or terminal tractors as `carriers` (#600). A day brings the timetable. Absent = no trains. */
  rail?: Omit<RailConfig, 'timetable'>
  /** The terminal's access road and teardrop loop (#146); absent = the generic landside layout. */
  accessRoad?: AccessRoadConfig
  /** The road from the out lanes at the far end of the terminal (`gate.outAt`) to the public one. */
  exitRoad?: ExitRoadConfig
}

/** The ships, trucks, trains and starting yard of one scenario. */
export interface OperatingDay {
  seed: number
  /** Time of day the run starts (s after midnight). */
  startClockS: number
  /** The vessel calls; `movesScale` replaces the day's own scale of moves per call. */
  ships(movesScale?: number): VesselConfig[]
  /** Multiplier on the default hourly truck profile. */
  truckScale: number
  /** Trucks an hour from midnight on, before `truckScale`; absent = `DEFAULT_HOURLY_PROFILE`. */
  truckProfile?: readonly number[]
  /** Shuttle carriers that serve the trucks beside the gate; only with the layout's `truckArea`. */
  landShuttles?: number
  /** Trains of the day; only with the layout's `rail`. */
  trains?: TrainTimes[]
  /** Truck appointment windows (TT-R15); absent = Poisson arrivals. */
  appointments?: AppointmentConfig
  holding?: HoldingConfig
  yardStart: YardStartConfig
  /** Empty pool (#149): the starting stock of empties. */
  emptyPool?: EmptyPoolConfig
  /** Share of the full boxes that are reefers (R19). */
  reeferShare?: number
  /** Share of the discharged boxes that are empty, and the sizes of all boxes; absent = `DEFAULT_CARGO`. */
  emptyShare?: number
  sizeMix?: Weights<ContainerSize>
  /** Shipping line mix of the boxes (#561); absent = the generic `DEFAULT_LINE_WEIGHTS`. */
  lines?: Weights<string>
  /** Port rotation of the service (spec #106): sets POL and POD; absent = the generic default rotation. */
  portRotation?: PortRotation
}

/** The kind of day, shared between terminals, so that a switch of terminal or version can keep it. */
export type DayId = 'normal-day' | 'peak-day'

/** Catalogue keys of a scenario's plain name, tagline, description and what to watch (start screen, #145). */
export interface ScenarioCopy {
  name: MessageKey
  tagline: MessageKey
  description: MessageKey
  watch: MessageKey
}

export interface CatalogueScenario {
  day: DayId
  /** Technical name of the preset (`presets.ts`): in event logs, saves and experiment files, so it never changes. */
  preset: string
  /** Technical description (`ScenarioConfig.description`). */
  description: string
  copy: ScenarioCopy
  operating: OperatingDay
}

interface VersionLabel {
  id: string
  label: MessageKey
}

/** A version that can run. */
export interface ReadyVersion extends VersionLabel {
  /** Date of sim t = 0 (yyyy-mm-dd). */
  startDate: string
  /** A version of the future: its runs start on `startDate`, not on today's date. */
  planned?: boolean
  /** What is assumed, and what is simpler than at the real terminal: listed on the start screen. */
  assumed?: readonly MessageKey[]
  simplified?: readonly MessageKey[]
  layout: TerminalLayout
  /** The first is chosen where the wanted day does not exist. */
  scenarios: readonly CatalogueScenario[]
}

/** A version still to come: shown as "Coming soon", cannot be chosen. */
export interface ComingVersion extends VersionLabel {
  layout?: undefined
  scenarios: readonly []
}

export type CatalogueVersion = ReadyVersion | ComingVersion

export interface CatalogueTerminal {
  id: string
  name: MessageKey
  place: MessageKey
  /** The quick start: it leads the list of scenarios in the settings. */
  quickStart?: boolean
  /** In time order; the start screen shows the choice only when there is more than one. */
  versions: readonly CatalogueVersion[]
}
