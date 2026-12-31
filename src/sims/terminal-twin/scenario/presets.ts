/**
 * Scenario presets (TT-15): TTI Algeciras baseline, Small automated, TTI Algeciras, peak day.
 * Every value is overridable in the setup dialog. The layout is derived from the
 * counts (`scenario/layout.ts`), not placed by hand.
 */
import { BAY_PITCH_M, RACK_GAP_M } from '../engine/yardLayout'
import { NORMAL_ARRIVAL_FILL } from './robBays'
import { DEFAULT_HOURLY_PROFILE, ScenarioBuilder } from './builder'
import { deriveBlockXs, deriveSts } from './layout'
import { TTI_FLOW_MIX, generateVessels } from './vesselGenerator'
import type { AccessRoadConfig, ApronLayout, AppointmentConfig, EmptyPoolConfig, FlowMix, HandoverConfig, HoldingConfig, PlanPaceConfig, PortRotation, RailConfig, ScenarioConfig, StsCraneClass, VesselConfig, Weights, YardPlacement, YardStartConfig } from './types'
import { EVENING_TRAIN } from './railSetup'
import {
  PEAK_DAY_CALL_LINES,
  PEAK_DAY_FLOW_MIX,
  PEAK_DAY_PRESET_NAME,
  PEAK_DAY_ROTATION,
  TTI_ACCESS_ROAD_RUNUP_M,
  TTI_ACCESS_ROAD_Z,
  TTI_BAYS,
  TTI_BLOCKS,
  TTI_CALL_LINES,
  TTI_LINE_WEIGHTS,
  TTI_PRESET_NAME,
  TTI_REEFERS,
  TTI_STS_CLASSES,
  TTI_TIERS,
  TTI_YARD_PLACEMENT,
} from '../terminals/tti-algeciras/constants'

// The TTI Algeciras constants live in the terminal folder; re-exported for the code that already imports them from here.
export { PEAK_DAY_FLOW_MIX, PEAK_DAY_ROTATION, TTI_BAYS, TTI_BLOCKS, TTI_ROWS, TTI_TIERS, TTI_YARD_TEU } from '../terminals/tti-algeciras/constants'

/**
 * #525: share of the starting imports a truck may collect from the first minute, in every preset. [A] unverified: on the peak
 * day it lets every booking up to about 18:30 have the job it asked for, and the rest of the imports ripen during the run.
 */
export const IMPORTS_READY_PCT = 75

interface TerminalSpec {
  name: string
  description: string
  seed: number
  quayM: number
  /** First STS number: TTI numbers its cranes 101-108. */
  stsFirst: number
  sts: number
  blocks: number
  bays: number
  tiers: number
  /** Where the blocks stand along the quay (#563), and how near its crane or block an SHC waits; absent = centred on the quay. */
  yardPlacement?: YardPlacement
  shc: number
  gate: { inLanes: number; outLanes: number }
  vessels: VesselConfig[]
  yardStart: YardStartConfig
  /** Multiplier on the default hourly truck profile. */
  truckScale: number
  /** Truck appointment windows (TT-R15); absent = Poisson arrivals. */
  appointments?: AppointmentConfig
  holding?: HoldingConfig
  /** Trucks served beside the gate by their own shuttle carriers (#577); absent = at the block ends. */
  handover?: HandoverConfig
  /** Container trains (#564); needs `handover`; absent = none. */
  rail?: RailConfig
  /** The terminal's access road and teardrop loop (#146); absent = the generic landside layout. */
  accessRoad?: AccessRoadConfig
  /** Reefers (R19): share of full boxes, and the racks of each block that has other than one; absent = none. */
  reefers?: { share: number; racks: Record<string, number> }
  /** Shipping line mix of the boxes (#561); absent = the generic `DEFAULT_LINE_WEIGHTS`. */
  lines?: Weights<string>
  /** Port rotation of the service (spec #106): sets POL and POD; absent = the generic default rotation. */
  portRotation?: PortRotation
  /** Empty pool (#149): the starting stock of empties. */
  emptyPool?: EmptyPoolConfig
  /** Load release-ahead (#186): see `YardConfig.loadReleaseAhead`; absent = off. */
  loadReleaseAhead?: number
  /** Yard reserve (#184, #188): see `YardConfig.reserveShare`; absent = none. */
  yardReserve?: number
  /** STS booms raise and lower around berthing (#298, subsystem mode `boom: 'real'`); absent = off. */
  booms?: boolean
  /** Measured pace for the crane plan's time estimates (#423): see `QuayConfig.planPace`; absent = nominal cycles. */
  planPace?: PlanPaceConfig
  /** `QuayConfig.workAroundNeighbours` and `waitForCranes`. */
  cranesCooperate?: boolean
  /** STS class by crane id (#303); cranes not listed are the default class (Malaccamax). */
  stsClasses?: Record<string, StsCraneClass>
}

/** TTI's access road (#146): the Isla Verde carriageway, entered `TTI_ACCESS_ROAD_RUNUP_M` south of the quay's end. */
const ttiAccessRoad = (quayM: number): AccessRoadConfig => ({ z: TTI_ACCESS_ROAD_Z, fromX: quayM + TTI_ACCESS_ROAD_RUNUP_M })

function terminal(spec: TerminalSpec): ScenarioConfig {
  const b = new ScenarioBuilder(spec.name, spec.description)
    .seed(spec.seed)
    .stsKinematics({ overlap: true })
    .ascKinematics({ hoistLoaded: PRESET_ASC_HOIST.loaded, hoistEmpty: PRESET_ASC_HOIST.empty })
    .moveVariation(10)
    .driverVariability(10)
    .startAt('2026-01-05T08:00:00Z') // daylight start (V11-03); fixtures keep 06:00 so goldens don't change
    .clockStart(8 * 3600)
    .quay(spec.quayM, { mooringS: 1800, unmooringS: 1200, ...(spec.planPace ? { planPace: spec.planPace } : {}), ...(spec.cranesCooperate ? { workAroundNeighbours: true, waitForCranes: true } : {}) })
    .vessels(spec.vessels)
    .shcs(spec.shc, { liftHeightM: CARRY_HEIGHT_M })
    // TT-R12: queue areas near every STS and every block's pads, and chained dispatch. Capacities are assumptions [unverified].
    .queueAreas({ stsCapacity: 3, blockCapacity: 3 })
    .decisions({ points: { shcDispatch: { strategy: 'chained-nearest' }, wtpPadSelection: { strategy: 'balanced' }, transferStallSelection: { strategy: 'spread-drops' } } })
    .ascsPerBlock(2)
    .cargo({ ...(spec.lines ? { lines: spec.lines } : {}), ...(spec.reefers ? { reeferShare: spec.reefers.share } : {}) })
    .yardStart({ ...spec.yardStart, importsReadyPct: IMPORTS_READY_PCT })
    .landside({
      // #525: the run's ships are all here within hours, so the exports trucks bring are for ships of the days after
      exportsForLaterCalls: true,
      hourlyProfile: DEFAULT_HOURLY_PROFILE.map((n) => Math.round(n * spec.truckScale)),
      gate: { inLanes: spec.gate.inLanes, outLanes: spec.gate.outLanes, oogLane: true },
      ...(spec.appointments ? { appointments: spec.appointments } : {}),
      ...(spec.holding ? { holding: spec.holding } : {}),
      ...(spec.handover ? { handover: spec.handover } : {}),
      ...(spec.accessRoad ? { accessRoad: spec.accessRoad } : {}),
    })
    .endWhen({ vesselsCompleted: spec.vessels.length })
  if (spec.portRotation) b.containerProps({ portRotation: spec.portRotation })
  b.arrivalFill(NORMAL_ARRIVAL_FILL)
  if (spec.emptyPool) b.emptyPool(spec.emptyPool)
  if (spec.loadReleaseAhead) b.loadReleaseAhead(spec.loadReleaseAhead)
  if (spec.yardReserve) b.yardReserve(spec.yardReserve)
  if (spec.booms) b.subsystems({ boom: 'real' })
  b.layout(BACKREACH_LAYOUT).apron({ ...BACKREACH_APRON, ...(spec.yardPlacement ? { queueReachM: QUEUE_REACH_M } : {}) })
  const base = b.build()
  const sts = deriveSts({ ...base, sts: [{ id: `STS${spec.stsFirst}`, gantryX: 0, groundPositions: 3 }] }, spec.sts, spec.quayM)
  for (const s of sts) {
    const craneClass = spec.stsClasses?.[s.id]
    b.sts(s.id, { gantryX: s.gantryX, groundPositions: s.groundPositions, ...(craneClass ? { craneClass } : {}) })
  }
  // two racks take the room of one bay, so that the blocks end in line
  const rackedBays = (id: string): { bays: number; reeferRacks?: number } => {
    const racks = spec.reefers ? (spec.reefers.racks[id] ?? 1) : 0
    return racks > 0 ? { bays: spec.bays - Math.round(((racks - 1) * RACK_GAP_M) / BAY_PITCH_M), reeferRacks: racks } : { bays: spec.bays }
  }
  deriveBlockXs(spec.quayM, spec.blocks, spec.yardPlacement).forEach((x, i) => b.block(`B${String(i + 1).padStart(2, '0')}`, { x, wtpPads: WTP_PADS_PER_ROW, tiers: spec.tiers, ...rackedBays(`B${String(i + 1).padStart(2, '0')}`) }))
  if (spec.yardPlacement) b.yardPlacement(spec.yardPlacement)
  const config = b.build()
  return spec.rail ? { ...config, rail: structuredClone(spec.rail) } : config
}

/**
 * Moves scale of the TTI presets (#165, #188): a call carries 10 times the moves of scale 0.1 (it was 0.05, then 0.1,
 * then 0.25, then 0.5). 0.5 was the floor of #188; spec #220 reached full size: at 1 the baseline and the peak
 * day complete with 0 violations (needs the yard reserve and `spread-drops` below, plus the rail and pad fixes
 * of #212, #213, #215 and the invariant speed-ups of #226, #228, #234, #237). The sim guide ("Realistic
 * volumes") has the measurements and `docs/reports/realistic-volume-reports.md` the reports of each step.
 */
export const TTI_MOVES_SCALE = 1
/** #186: load boxes per crane staged on WTP pads ahead of their ground positions (an assumption, tune with `tt:profile`). */
export const TTI_LOAD_RELEASE_AHEAD = 4
/** #188: share of every TTI block's stacks kept free of pre-fill and discharge (pairs of bays), so a dig always finds room for its blockers. [assumed] */
export const TTI_YARD_RESERVE = 0.1

/** TTI has 23 shuttle carriers; some of them serve the trucks beside the gate (#577). [A] how many: `docs/reports/gate-handover-report.md`. */
export const TTI_SHUTTLES = 23
export const TTI_LAND_SHUTTLES = 5
export const PEAK_DAY_LAND_SHUTTLES = 8
/** Truck places beside TTI's gate (#577): published, 2022 (`knowledge-base/dk_ops__rail_container_trains.md`, section 4). */
export const TTI_TRUCK_PLACES = 8
/**
 * [A] Trains at TTI (#564): one a day from and to Madrid, a second one in the evening of the peak day. No source gives the hours,
 * the length, the boxes or the machines of TTI's trains. The first one arrives when the first ship berths, about when its first box moves
 * (a rule for every TTI day: `tests/trains.test.ts`). What is known is in `knowledge-base/dk_ops__rail_container_trains.md`.
 */
const TTI_TRAIN = { arriveClockS: 8.5 * 3600, departClockS: 14.5 * 3600 }
const TTI_RAIL: RailConfig = { timetable: [TTI_TRAIN], wagons: 20, wagonType: 'flat-60', maxStack: 1, boxesIn: 28, boxesOut: 28, rowPlaces: 28, stackers: 2, tracks: 3, liftsPerHour: 13, place: 'Madrid', unverified: true }

/** [A] Bookings the peak day takes per hour (#577). */
export const PEAK_DAY_BOOKINGS_PER_HOUR = 104

/**
 * #423: pace of the TTI layout for the crane plan's time estimates, measured on the peak day (seeds 1 and 2) and the
 * baseline (engine 0.83.0): `docs/reports/crane-plan-report.md`; `loadBoxesPerHour` again with the lanes behind the crane
 * (engine 0.85.0): `docs/reports/shuttle-lanes-report.md`. Check it after a change to the yard, the shuttles or the cranes:
 * "Checking the pace" in the first report.
 */
export const TTI_PLAN_PACE: PlanPaceConfig = {
  liftExtraS: 6,
  loadStartS: 400,
  boxWaitS: 15,
  loadBoxesPerHour: 112,
  dischargeLoadShare: 0.5,
  hatchExtraS: 15,
  lashingWaitS: 110,
}

/**
 * The quay side of the presets, as at TTI Algeciras: cranes set boxes down behind their landside legs, under the backreach
 * ("the backreach lane of the quay crane", TTI's commercial manager, Port Technology 68, 2015), hatch covers go between the
 * legs, and the pads start about 80 m from the quay edge (measured on the aerial photo in `docs/reference/tti-algeciras/`).
 * [A] The number of lanes (3) and their spacing: a shuttle carrier is drawn 5.4 m wide over its walkways,
 * and the last lane must lie within the 18 m backreach. The two apron lanes lie far enough apart to pass, pads as far
 * apart as an ASC's trolley reaches. Two rows of pads 18 m apart, the rear one 8 m from the stacks, as measured on the same photo.
 */
export const BACKREACH_LAYOUT = { stsGroundLaneZ0M: 37.2, stsGroundLaneSpacingM: 5.8 }
export const BACKREACH_APRON: Partial<ApronLayout> = {
  westboundZ: 56.2,
  eastboundZ: 62.4,
  padClearZ: 75.4,
  parkingZ: 71.4,
  parkingPitchM: 7.5,
  queueZ: 75.4,
  queuePitchM: 9.5,
  wtpZ: 86.4,
  padRows: 2,
  padRowPitchM: 18,
  keepClear: true,
}
/** [A] WTP pads across a block, in each row. Four, not the default five, so that an SHC finds room to wait between the pads of two blocks. */
export const WTP_PADS_PER_ROW = 4
/** [A] How far from its crane or block an SHC may wait (m): the next two gaps between blocks 31 m apart. */
export const QUEUE_REACH_M = 60
/** [A] A shuttle carrier stacks one over one, so it carries a box just over a standing high-cube (2.9 m). */
export const CARRY_HEIGHT_M = 3.1

/**
 * Yard crane hoist of the presets (#571): 36 m/min loaded and 72 m/min empty, as published for the ASCs of Rotterdam, Antwerp
 * and Hamburg (Port Technology 44). TTI publishes no figure. The loaded acceleration is Kalmar's 0.35 m/s²; the empty one is [A].
 */
export const PRESET_ASC_HOIST = {
  loaded: { vMax: 0.6, accel: 0.35, decel: 0.35 },
  empty: { vMax: 1.2, accel: 0.5, decel: 0.5 },
}

/** Vessel calls for a TTI-style hub: ~85% transshipment, a spread of sizes. */
function hubVessels(count: number, intervalS: number, jitterS: number, movesScale: number, seed: number, callLines: readonly string[], flowMix: FlowMix = TTI_FLOW_MIX): VesselConfig[] {
  return generateVessels({
    count,
    startS: 0,
    intervalS,
    jitterS,
    seed,
    movesScale,
    sizeMix: { ulcv: 2, 'neo-panamax': 3, panamax: 3, feedermax: 2 },
    lineWeights: TTI_LINE_WEIGHTS,
    callLines,
    flowMix,
  })
}

export { PEAK_DAY_PRESET_NAME, TTI_PRESET_NAME }
export const SMALL_PRESET_NAME = 'Small automated'

/** Options a preset builder takes (#355 retro): `movesScale` replaces the preset's own moves scale (`tt:run --moves-scale`). */
export interface PresetOptions {
  movesScale?: number
}

export const presets: Record<string, (opts?: PresetOptions) => ScenarioConfig> = {
  'TTI Algeciras baseline': (opts) =>
    terminal({
      name: 'TTI Algeciras baseline',
      description:
        '850 m quay, 8 STS (101-108), 16 blocks x 2 ASC x 8 rows x 45 bays x 5 tiers (bay count derived from 28,647 TEU: an assumption), 23 SHC (5 of them serve the trucks beside the gate), gate 3 in / 3 out + OOG, ~85% transshipment',
      seed: 2026,
      quayM: 850,
      stsFirst: 101,
      sts: 8,
      blocks: TTI_BLOCKS,
      bays: TTI_BAYS,
      tiers: TTI_TIERS,
      yardPlacement: TTI_YARD_PLACEMENT,
      shc: TTI_SHUTTLES - TTI_LAND_SHUTTLES,
      handover: { kind: 'gate-area', places: TTI_TRUCK_PLACES, carriers: TTI_LAND_SHUTTLES, fetchAhead: true },
      rail: TTI_RAIL,
      gate: { inLanes: 3, outLanes: 3 },
      vessels: hubVessels(4, 3 * 3600, 900, opts?.movesScale ?? TTI_MOVES_SCALE, 11, TTI_CALL_LINES),
      // #149: a hub yard holds mostly transshipment boxes waiting for their onward vessel, a minority of imports, and an empty depot
      yardStart: { mode: 'prefilled', targetPct: 60, mix: { import: 25, export: 10, transshipment: 65 } },
      truckScale: 1,
      accessRoad: ttiAccessRoad(850),
      reefers: TTI_REEFERS,
      lines: TTI_LINE_WEIGHTS,
      emptyPool: { count: 1200, maxAgeS: 7 * 86400 },
      loadReleaseAhead: TTI_LOAD_RELEASE_AHEAD,
      yardReserve: TTI_YARD_RESERVE,
      booms: true,
      planPace: TTI_PLAN_PACE,
      cranesCooperate: true,
      stsClasses: TTI_STS_CLASSES,
    }),
  [SMALL_PRESET_NAME]: (opts) =>
    terminal({
      name: SMALL_PRESET_NAME,
      description: '400 m quay, 3 STS, 6 blocks, 8 SHC: a small automated terminal',
      seed: 7,
      quayM: 400,
      stsFirst: 1,
      sts: 3,
      blocks: 6,
      bays: 30,
      tiers: 4,
      shc: 8,
      gate: { inLanes: 2, outLanes: 2 },
      vessels: generateVessels({
        count: 3,
        startS: 0,
        intervalS: 4 * 3600,
        jitterS: 600,
        seed: 5,
        movesScale: opts?.movesScale ?? 0.1,
        sizeMix: { feedermax: 2, panamax: 2, feeder: 1 },
        flowMix: { import: 30, export: 30, transshipment: 40 },
      }),
      yardStart: { mode: 'prefilled', targetPct: 60 },
      truckScale: 0.4,
    }),
  'TTI Algeciras, peak day': (opts) =>
    terminal({
      name: 'TTI Algeciras, peak day',
      description:
        'TTI layout; 5 vessels arrive within 40 minutes; heavy truck peak (about 3x the default profile); Asia-Mediterranean port rotation and ~89% transshipment (all unverified assumptions)',
      seed: 99,
      quayM: 850,
      stsFirst: 101,
      sts: 8,
      blocks: TTI_BLOCKS,
      bays: TTI_BAYS,
      tiers: TTI_TIERS,
      yardPlacement: TTI_YARD_PLACEMENT,
      shc: TTI_SHUTTLES - PEAK_DAY_LAND_SHUTTLES,
      handover: { kind: 'gate-area', places: TTI_TRUCK_PLACES, carriers: PEAK_DAY_LAND_SHUTTLES, fetchAhead: true },
      rail: { ...TTI_RAIL, timetable: [TTI_TRAIN, EVENING_TRAIN] },
      gate: { inLanes: 3, outLanes: 3 },
      vessels: hubVessels(5, 600, 300, opts?.movesScale ?? TTI_MOVES_SCALE, 21, PEAK_DAY_CALL_LINES, PEAK_DAY_FLOW_MIX),
      yardStart: { mode: 'prefilled', targetPct: 75, mix: { import: 15, export: 8, transshipment: 77 } },
      truckScale: 3,
      // Peak day: appointments bunched into the first two hours (x1.5, 4 windows). [A] unverified: TTI's real window
      // length, caps and peak shape are not public; the cap is what 8 truck places and their
      // carriers can serve without a queue on the public road (#577).
      appointments: { windowS: 1800, maxPerWindow: PEAK_DAY_BOOKINGS_PER_HOUR / 2, moveWithinS: 4 * 3600, stallServiceS: 240, bunching: [{ fromS: 0, toS: 7200, factor: 1.5 }], unverified: true },
      // [A] unverified: TTI's real number of holding positions is not public.
      holding: { positions: 6, unverified: true },
      accessRoad: ttiAccessRoad(850),
      reefers: TTI_REEFERS,
      lines: TTI_LINE_WEIGHTS,
      portRotation: PEAK_DAY_ROTATION,
      emptyPool: { count: 1500, maxAgeS: 7 * 86400 },
      loadReleaseAhead: TTI_LOAD_RELEASE_AHEAD,
      yardReserve: TTI_YARD_RESERVE,
      booms: true,
      planPace: TTI_PLAN_PACE,
      cranesCooperate: true,
      stsClasses: TTI_STS_CLASSES,
    }),
}
