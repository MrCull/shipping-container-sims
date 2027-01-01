/**
 * London Gateway with four berths, as in December 2026 (#602). [V] published by the operator, [M] measured on a satellite picture of
 * 6 August 2025, [A] assumed: `docs/reference/london-gateway/MEASUREMENTS.md` and `REPO-NOTES.md`. World X = 1,677.5 less the `u` of
 * the measurements, so berth 1 (east) is at X = 0 and berth 4 (west) at X = 1,690: looking inland, +X runs to the left. Pure.
 */
import { QUEUE_REACH_M, SHUTTLE_YARD } from '../shuttleYard'
import type { TerminalLayout } from '../types'
import { LG_RAIL } from './railTerminal'

/** World X of a place `u` metres east of the measurements' origin. */
export const xOf = (u: number): number => Math.round((1677.5 - u) * 10) / 10

/** [V] Four berths in one straight line. */
export const LG_QUAY_M = 1690

/** [M] The blocks from west to east: middle (`u`) and 20 ft bays. Nine in the west, a gap of 180 m, thirty in the east. */
const WEST: [u: number, bays: number][] = [[45, 49], [80, 49], [116, 49], [151, 49], [187, 49], [222, 48], [258, 47], [294, 46], [329, 46]]
const EAST: [u: number, bays: number][] = [
  [544, 41], [580, 40], [615, 38], [651, 38], [686, 38], [722, 37], [757, 37], [793, 37], [828, 37], [874, 37],
  [910, 37], [945, 37], [981, 37], [1016, 37], [1052, 37], [1087, 37], [1123, 37], [1158, 36], [1194, 36], [1229, 36],
  [1276, 36], [1312, 36], [1347, 36], [1383, 36], [1418, 36], [1454, 35], [1489, 34], [1525, 32], [1560, 31], [1596, 30],
]
/** In the order of the block numbers, which count up with X: B01 is the easternmost. */
const BLOCKS = [...WEST, ...EAST].reverse()

/**
 * [M] The quay area is 44 m deeper than TTI's: two rows of handover places 121 to 150 m from the crane rails, the first box 156 m from
 * the quay edge. [A] Where the carriers drive on it: the two lanes stay near the cranes.
 */
const DEEPER_M = 43.6
const { apron } = SHUTTLE_YARD
const later = (z: number | undefined): number => Math.round(((z ?? 0) + DEEPER_M) * 10) / 10

export const LG_LAYOUT_TODAY: TerminalLayout = {
  ...SHUTTLE_YARD,
  quayM: LG_QUAY_M,
  stsFirst: 1,
  // [V] 16, all of them for the largest ships
  sts: 16,
  booms: true,
  cranesCooperate: true,
  apron: { ...apron, padClearZ: later(apron.padClearZ), parkingZ: later(apron.parkingZ), queueZ: later(apron.queueZ), wtpZ: later(apron.wtpZ), queueReachM: QUEUE_REACH_M },
  // [A] shuttles fill the row nearest the stacks first; the measured picture has boxes on both rows, no source gives the rule
  padSelection: 'balanced-stack-first',
  // [V] 39 blocks with two yard cranes each; [M] ten rows, six truck places; [V] five high
  blocks: BLOCKS.length,
  bays: 36,
  blockBays: BLOCKS.map(([, bays]) => bays),
  rows: 10,
  truckPlaces: 6,
  tiers: 5,
  yardPlacement: { firstBlockX: xOf(BLOCKS[0]![0]), pitchM: 35.5, at: BLOCKS.map(([u]) => xOf(u)) },
  // [V] over 3,000 reefer places. [A] One rack of 80 in every block, at the truck end: 3,120. Most real ones stand mid-block.
  reeferRacks: {},
  // [A] as at TTI
  loadReleaseAhead: 4,
  yardReserve: 0.1,
  // [V] 60, of which 21 electric
  shuttles: 60,
  // [V] 12 lanes; [A] six each way; [M] about 840 m beyond the west end of the quay
  gate: { inLanes: 6, outLanes: 6, oogLane: false, end: 'high-x', distanceM: 820, runupM: 140 },
  truckRoad: 'stepped',
  rail: LG_RAIL,
}
