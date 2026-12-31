/** TTI Algeciras as it stands today: quay, cranes, yard, shuttle carriers, gate and rail. Measured and published figures: `constants.ts`. Pure. */
import type { AccessRoadConfig, PlanPaceConfig } from '../../scenario/types'
import { QUEUE_REACH_M, SHUTTLE_YARD } from '../shuttleYard'
import type { TerminalLayout } from '../types'
import { TTI_ACCESS_ROAD_RUNUP_M, TTI_ACCESS_ROAD_Z, TTI_BAYS, TTI_BLOCKS, TTI_REEFER_RACKS, TTI_STS_CLASSES, TTI_TIERS, TTI_YARD_PLACEMENT } from './constants'

/** #186: load boxes per crane staged on WTP pads ahead of their ground positions (an assumption, tune with `tt:profile`). */
export const TTI_LOAD_RELEASE_AHEAD = 4
/** #188: share of every TTI block's stacks kept free of pre-fill and discharge (pairs of bays), so a dig always finds room for its blockers. [assumed] */
export const TTI_YARD_RESERVE = 0.1

/** TTI has 23 shuttle carriers; a day says how many of them serve the trucks beside the gate (#577). */
export const TTI_SHUTTLES = 23
/** Truck places beside TTI's gate (#577): published, 2022 (`knowledge-base/dk_ops__rail_container_trains.md`, section 4). */
export const TTI_TRUCK_PLACES = 8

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

const QUAY_M = 850

/** TTI's access road (#146): the Isla Verde carriageway, entered `TTI_ACCESS_ROAD_RUNUP_M` south of the quay's end. */
const ACCESS_ROAD: AccessRoadConfig = { z: TTI_ACCESS_ROAD_Z, fromX: QUAY_M + TTI_ACCESS_ROAD_RUNUP_M }

/**
 * [A] TTI's trains (#564): from and to Madrid. No source gives their length, the boxes or the machines. What is known is in
 * `knowledge-base/dk_ops__rail_container_trains.md`. The times are the day's (`days.ts`).
 */
export const TTI_RAIL: TerminalLayout['rail'] = { wagons: 20, wagonType: 'flat-60', maxStack: 1, boxesIn: 28, boxesOut: 28, rowPlaces: 28, stackers: 2, tracks: 3, liftsPerHour: 13, place: 'Madrid', unverified: true }

export const TTI_LAYOUT_TODAY: TerminalLayout = {
  ...SHUTTLE_YARD,
  quayM: QUAY_M,
  stsFirst: 101,
  sts: 8,
  stsClasses: TTI_STS_CLASSES,
  booms: true,
  planPace: TTI_PLAN_PACE,
  cranesCooperate: true,
  apron: { ...SHUTTLE_YARD.apron, queueReachM: QUEUE_REACH_M },
  blocks: TTI_BLOCKS,
  bays: TTI_BAYS,
  baysDerived: true,
  tiers: TTI_TIERS,
  yardPlacement: TTI_YARD_PLACEMENT,
  reeferRacks: TTI_REEFER_RACKS,
  loadReleaseAhead: TTI_LOAD_RELEASE_AHEAD,
  yardReserve: TTI_YARD_RESERVE,
  shuttles: TTI_SHUTTLES,
  gate: { inLanes: 3, outLanes: 3 },
  truckArea: { places: TTI_TRUCK_PLACES, fetchAhead: true },
  rail: TTI_RAIL,
  accessRoad: ACCESS_ROAD,
}
