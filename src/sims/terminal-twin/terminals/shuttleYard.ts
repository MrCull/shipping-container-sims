/**
 * What the terminals here have in common so far: shuttle carriers between the quay cranes and blocks at right angles to the
 * quay, each with two yard cranes. A layout spreads `SHUTTLE_YARD` and replaces what differs. Pure.
 */
import type { ApronLayout } from '../scenario/types'
import type { TerminalLayout } from './types'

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

export const SHUTTLE_YARD = {
  groundLanes: BACKREACH_LAYOUT,
  apron: BACKREACH_APRON,
  padsPerRow: WTP_PADS_PER_ROW,
  ascsPerBlock: 2,
  ascHoist: PRESET_ASC_HOIST,
  shuttleLiftM: CARRY_HEIGHT_M,
  // TT-R12: queue areas near every STS and every block's pads. Capacities are assumptions [unverified].
  queueAreas: { stsCapacity: 3, blockCapacity: 3 },
} satisfies Partial<TerminalLayout>
