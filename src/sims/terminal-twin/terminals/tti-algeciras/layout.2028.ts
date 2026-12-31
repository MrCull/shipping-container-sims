/**
 * TTI Algeciras as planned for 2028, phase B1 (#601): six more blocks, twelve yard cranes and two quay cranes, and trucks that drive
 * to the block ends, in at the north and out at the south. A plan, not a terminal that exists. Sources, dates and gaps:
 * `knowledge-base/dk_ops__tti_algeciras_2028.md`. What differs from today only; [A] figures are listed on the start screen. Pure.
 */
import type { ExitRoadConfig } from '../../scenario/types'
import type { TerminalLayout } from '../types'
import { TTI_BLOCKS, TTI_REEFER_RACKS } from './constants'
import { TTI_LAYOUT_TODAY, TTI_PLAN_PACE, TTI_RAIL } from './layout.today'

/** [V] 22 blocks with two yard cranes each. [A] The six new ones stand south of today's, at the same pitch and of the same size. */
export const TTI_2028_BLOCKS = 22
/** [V] "Two of the big ones" more. [A] The two at the south end, of the largest class (the default one). */
export const TTI_2028_STS = 10
/** [A] Today's 23 and six for the new blocks: 21 hybrid ones are ordered, but no source gives the total. */
export const TTI_2028_SHUTTLES = 29

/** [V] "Some 900" more reefer plugs. [A] 14 racks of 64 places (896), shared out over the new blocks. */
const NEW_BLOCK_RACKS = [2, 2, 2, 2, 3, 3]
export const TTI_2028_REEFER_RACKS: Record<string, number> = {
  ...TTI_REEFER_RACKS,
  ...Object.fromEntries(NEW_BLOCK_RACKS.map((racks, i) => [`B${TTI_BLOCKS + 1 + i}`, racks])),
}

/** [A] The way out to the Isla Verde road: between the scrub and the field north of it and the tank farm south of it, then behind the farm. */
const EXIT_ROAD: ExitRoadConfig = { z: 635, toX: 1160 }

/**
 * [A] Today's train and reach stackers. No shuttle carrier serves the land side any more, so terminal tractors with trailers run the
 * boxes (#600), as Ineco describes for the rail terminal beside TTI; how many: five for each stacker.
 */
const RAIL: TerminalLayout['rail'] = { ...TTI_RAIL!, rowPlaces: undefined, carriers: { kind: 'tractors', count: 10 } }

export const TTI_LAYOUT_2028: TerminalLayout = {
  ...TTI_LAYOUT_TODAY,
  truckArea: undefined,
  rail: RAIL,
  sts: TTI_2028_STS,
  blocks: TTI_2028_BLOCKS,
  reeferRacks: TTI_2028_REEFER_RACKS,
  shuttles: TTI_2028_SHUTTLES,
  // [A] measured on the twin, no source: more blocks and carriers bring more load boxes an hour: `docs/reports/tti-2028-report.md`, "Crane plan times"
  planPace: { ...TTI_PLAN_PACE, loadBoxesPerHour: 170 },
  // [V] trucks leave at the south, [A] with today's number of lanes
  gate: { ...TTI_LAYOUT_TODAY.gate, outAt: 'far-end' },
  exitRoad: EXIT_ROAD,
}
