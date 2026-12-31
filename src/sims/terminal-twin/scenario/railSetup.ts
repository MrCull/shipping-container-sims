/**
 * Trains as the setup dialog offers them (#564): how many a day, single or double-stacked. A scenario with its own `rail` keeps
 * its wagons, boxes and machines; one without gets a short train. Whether boxes may be stacked is a property of the place.
 */
import type { RailConfig, ScenarioConfig, TrainTimes } from './types'

export interface TrainSetup {
  /** Trains a day; 0 = none. */
  perDay: number
  /** Well wagons with a second layer of boxes. */
  stacked: boolean
}

/** The most trains a day the dialog offers: one track, and a train stands there for hours. */
export const MAX_TRAINS_A_DAY = 2
/** [A] The second train of a day, long after the first has left. */
export const EVENING_TRAIN: TrainTimes = { arriveClockS: 20 * 3600, departClockS: 2 * 3600 }

/** [A] The train of a scenario that has none of its own: half of TTI's. */
const SHORT_TRAIN: RailConfig = { timetable: [{ arriveClockS: 11 * 3600, departClockS: 17 * 3600 }], wagons: 10, wagonType: 'flat-60', maxStack: 2, boxesIn: 14, boxesOut: 14, rowPlaces: 16, stackers: 2, liftsPerHour: 13, unverified: true }
/** [A] Ground places beside the track for each wagon, as at TTI today (28 for 20). */
const ROW_PLACES_PER_WAGON = 1.4
/** [A] Boxes a double-stacked train carries for each one on a train of as many flat wagons. */
const STACKED_BOXES = 1.25

/** Only a scenario that says so is somewhere bridges and wires are too low: the others are made-up places. */
export const mayStack = (own: Pick<ScenarioConfig, 'rail'>): boolean => (own.rail?.maxStack ?? 2) === 2

/** Somebody can run a train's boxes: the shuttles that serve the trucks beside the gate, or the scenario's own tractors where trucks drive to the blocks (#600). */
export const trainsCanCome = (config: Pick<ScenarioConfig, 'rail' | 'landside'>): boolean => config.landside?.handover !== undefined || config.rail?.carriers?.kind === 'tractors'

/** The same trains where shuttles run the boxes, over a row of ground places. */
export function railWithShuttles(rail: RailConfig): RailConfig {
  if (rail.carriers?.kind !== 'tractors') return rail
  const own = { ...rail, rowPlaces: rail.rowPlaces ?? Math.max(3 * rail.stackers, Math.round(rail.wagons * ROW_PLACES_PER_WAGON)) }
  delete own.carriers
  return own
}

export const trainSetupOf = (config: Pick<ScenarioConfig, 'rail'>): TrainSetup => ({ perDay: config.rail?.timetable.length ?? 0, stacked: config.rail?.wagonType === 'well-40' })

export function railFor(own: RailConfig | undefined, setup: TrainSetup): RailConfig | undefined {
  if (setup.perDay === 0) return undefined
  const base = structuredClone(own ?? SHORT_TRAIN)
  const timetable = [...base.timetable, EVENING_TRAIN].slice(0, setup.perDay)
  if (setup.stacked === (base.wagonType === 'well-40')) return { ...base, timetable }
  const k = setup.stacked ? STACKED_BOXES : 1 / STACKED_BOXES
  return { ...base, timetable, wagonType: setup.stacked ? 'well-40' : 'flat-60', boxesIn: Math.round(base.boxesIn * k), boxesOut: Math.round(base.boxesOut * k) }
}
