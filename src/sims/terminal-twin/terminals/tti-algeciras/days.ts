/** The days TTI Algeciras can run: ships, trucks, trains and the yard they start with. Pure. */
import { EVENING_TRAIN } from '../../scenario/railSetup'
import type { FlowMix, TrainTimes, VesselConfig } from '../../scenario/types'
import { generateVessels, TTI_FLOW_MIX } from '../../scenario/vesselGenerator'
import type { OperatingDay } from '../types'
import { PEAK_DAY_CALL_LINES, PEAK_DAY_FLOW_MIX, PEAK_DAY_ROTATION, TTI_CALL_LINES, TTI_LINE_WEIGHTS, TTI_REEFER_SHARE } from './constants'

/**
 * Moves scale of the TTI presets (#165, #188): a call carries 10 times the moves of scale 0.1 (it was 0.05, then 0.1,
 * then 0.25, then 0.5). 0.5 was the floor of #188; spec #220 reached full size: at 1 the baseline and the peak
 * day complete with 0 violations (needs the yard reserve and `spread-drops` below, plus the rail and pad fixes
 * of #212, #213, #215 and the invariant speed-ups of #226, #228, #234, #237). The sim guide ("Realistic
 * volumes") has the measurements and `docs/reports/realistic-volume-reports.md` the reports of each step.
 */
export const TTI_MOVES_SCALE = 1

/** Shuttle carriers that serve the trucks beside the gate (#577). [A] how many: `docs/reports/gate-handover-report.md`. */
export const TTI_LAND_SHUTTLES = 5
export const PEAK_DAY_LAND_SHUTTLES = 8

/**
 * [A] Train times at TTI (#564): one train a day, a second one in the evening of the peak day. No source gives the hours. The first
 * one arrives when the first ship berths, about when its first box moves (a rule for every TTI day: `tests/trains.test.ts`).
 */
const TTI_TRAIN: TrainTimes = { arriveClockS: 8.5 * 3600, departClockS: 14.5 * 3600 }

/** [A] Bookings the peak day takes per hour (#577). */
export const PEAK_DAY_BOOKINGS_PER_HOUR = 104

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

/** Daylight start (V11-03); fixtures keep 06:00 so goldens don't change. */
const START_CLOCK_S = 8 * 3600

export const TTI_NORMAL_DAY: OperatingDay = {
  seed: 2026,
  startClockS: START_CLOCK_S,
  ships: (movesScale = TTI_MOVES_SCALE) => hubVessels(4, 3 * 3600, 900, movesScale, 11, TTI_CALL_LINES),
  truckScale: 1,
  landShuttles: TTI_LAND_SHUTTLES,
  trains: [TTI_TRAIN],
  // #149: a hub yard holds mostly transshipment boxes waiting for their onward vessel, a minority of imports, and an empty depot
  yardStart: { mode: 'prefilled', targetPct: 60, mix: { import: 25, export: 10, transshipment: 65 } },
  emptyPool: { count: 1200, maxAgeS: 7 * 86400 },
  reeferShare: TTI_REEFER_SHARE,
  lines: TTI_LINE_WEIGHTS,
}

export const TTI_PEAK_DAY: OperatingDay = {
  seed: 99,
  startClockS: START_CLOCK_S,
  ships: (movesScale = TTI_MOVES_SCALE) => hubVessels(5, 600, 300, movesScale, 21, PEAK_DAY_CALL_LINES, PEAK_DAY_FLOW_MIX),
  truckScale: 3,
  landShuttles: PEAK_DAY_LAND_SHUTTLES,
  trains: [TTI_TRAIN, EVENING_TRAIN],
  // Peak day: appointments bunched into the first two hours (x1.5, 4 windows). [A] unverified: TTI's real window
  // length, caps and peak shape are not public; the cap is what 8 truck places and their
  // carriers can serve without a queue on the public road (#577).
  appointments: { windowS: 1800, maxPerWindow: PEAK_DAY_BOOKINGS_PER_HOUR / 2, moveWithinS: 4 * 3600, stallServiceS: 240, bunching: [{ fromS: 0, toS: 7200, factor: 1.5 }], unverified: true },
  // [A] unverified: TTI's real number of holding positions is not public.
  holding: { positions: 6, unverified: true },
  yardStart: { mode: 'prefilled', targetPct: 75, mix: { import: 15, export: 8, transshipment: 77 } },
  emptyPool: { count: 1500, maxAgeS: 7 * 86400 },
  reeferShare: TTI_REEFER_SHARE,
  lines: TTI_LINE_WEIGHTS,
  portRotation: PEAK_DAY_ROTATION,
}

/** Today's day at a terminal that serves its trucks at the blocks (#601): the same ships, trucks and yard, no carriers for the trucks and no trains. */
function atTheBlocks({ landShuttles: _landShuttles, trains: _trains, ...day }: OperatingDay): OperatingDay {
  return day
}
/** The 2028 days: today's, so that the two versions can be compared. */
export const TTI_2028_NORMAL_DAY = atTheBlocks(TTI_NORMAL_DAY)
export const TTI_2028_PEAK_DAY = atTheBlocks(TTI_PEAK_DAY)
