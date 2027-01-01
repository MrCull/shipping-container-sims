/**
 * The rail terminal behind London Gateway's yard (#602), the east one of the two: six tracks under five gantries, with cassettes for the
 * boxes beside them. [V] tracks, gantries and cassettes; [M] places measured on the satellite picture of 6 August 2025; [A] the rest:
 * `docs/reference/london-gateway/REPO-NOTES.md`. Pure.
 */
import type { TerminalLayout } from '../types'
import type { TrainTimes } from '../../scenario/types'

/**
 * Where the first track meets the end by the gate, and the tracks' angle to the quay: map bearing 87.4 against 79.6. Set 12 m further from
 * the quay than measured: the drawn truck road behind the west blocks is wider than the real one, and the tractors' road lies between.
 */
export const LG_RAIL_PLACE = { x: 1677.5, z: 632, turnDeg: 7.76 }
/** [M] Track centre lines landside of the first (m): six working tracks and three through lines. */
export const LG_TRACKS_M = [0, 4.2, 9.6, 15, 19.4, 24.7, 33.1, 38.5, 44.1]
export const LG_WORKING_TRACKS = 6
/** [V] The working tracks' length (m). */
export const LG_TRACK_M = 775

export const LG_RAIL: NonNullable<TerminalLayout['rail']> = {
  // [A] 30 wagons of 60 ft: 590 m, on tracks of 775 m [V]
  wagons: 30,
  wagonType: 'flat-60',
  maxStack: 1,
  boxesIn: 36,
  boxesOut: 36,
  // [V] five gantries for the six tracks
  stackers: 5,
  gantries: { ...LG_RAIL_PLACE, tracksM: LG_TRACK_M, tracksAtM: LG_TRACKS_M.slice(0, LG_WORKING_TRACKS) },
  // [V] tractors move the boxes on cassettes; [A] how many
  carriers: { kind: 'cassettes', count: 50, tractors: 14 },
  liftsPerHour: 22,
  days: 2,
  // [A] the freight trains here stand for four to five hours
  readyS: 1800,
  unverified: true,
}

/** [A] Eleven trains a day, spread evenly: the operator's 22 services read as 11 that come and go. Each stays four and a half hours. */
const TRAINS_A_DAY = 11
const STAY_S = 4.5 * 3600
export const LG_TRAINS: TrainTimes[] = Array.from({ length: TRAINS_A_DAY }, (_, i) => {
  const arriveClockS = Math.round(((i + 0.5) * 86_400) / TRAINS_A_DAY / 300) * 300
  return { arriveClockS, departClockS: (arriveClockS + STAY_S) % 86_400 }
})
