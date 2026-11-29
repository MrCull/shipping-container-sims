/**
 * Lock & Load world geometry (metres): x across the quay (+ is waterside), y up, z along the quay. Shared by the
 * pure engine and the Three.js renderer, so both agree where the deck, rows and crane are. Pure data, no imports.
 */

/** A 40 ft box: width, height, length (m). */
export const BOX_W = 2.44
export const BOX_H = 2.59
export const BOX_L = 12.19
export const BOX_HALF = BOX_W / 2
/** A 20 ft box's length (m): same width and height. Two sit end to end, fore and aft, in a 40 ft bay. */
export const BOX_L_20 = 6.06
/** Box length (m) for a size class (ft). */
export const boxLength = (size: 20 | 40 | undefined): number => (size === 20 ? BOX_L_20 : BOX_L)
/** A 20 ft box's centre along the quay (z) from the 40 ft bay centre: aft is +z, fore is -z. */
export const END_Z = (BOX_L - BOX_L_20) / 2 + 0.03

/** Boom underside height, and the rope sheave height on the trolley the pendulum hangs from. */
export const BOOM_Y = 28
export const SHEAVE_Y = BOOM_Y + 2.4
/** From the headblock top (the hoist point) to the spreader underside. */
export const HEADBLOCK_TO_BOTTOM = 1.15

/** Ship: deck (hatch cover top) height and hull extent across the quay. */
export const DECK_Y = 3.6
export const HULL_X0 = 4
export const HULL_X1 = 26
export const SHIP_CX = 15
export const ROW_GAP = 2.75
/** Row centres in bay 14, index 0 nearest the quay. */
export const ROW_X: readonly number[] = [0, 1, 2, 3, 4, 5].map((i) => SHIP_CX + (i - 2.5) * ROW_GAP)
/** Real row numbers by row index (even to landside of the centreline, odd to waterside). */
export const ROW_LABELS: readonly string[] = ['06', '04', '02', '01', '03', '05']
/** Deck tier number of the box placed on a stack of `height` boxes (82, 84, ...). */
export const tierLabel = (height: number): string => String(82 + 2 * height)
/** The real labels of a cell in bay 14: row index (0..5) and tier index (0 is deck tier 82). */
export function cellLabel(row: number, tier: number): { row: string; tier: string } {
  return { row: ROW_LABELS[row]!, tier: tierLabel(tier) }
}

/** The crane's legs: waterside and landside rails. */
export const WATERSIDE_LEG_X = -3
export const LANDSIDE_LEG_X = -33
/** Trolley travel limits. */
export const TROLLEY_MIN_X = -27
export const TROLLEY_MAX_X = 30
/** Rope length limits. */
export const ROPE_MIN = 3
export const ROPE_MAX = 36
/** Water surface height (a box below it is in the harbour). */
export const WATER_Y = -2.2
/** The truck lane under the landside of the crane: lane centre x, and the chassis (box seat) top. */
export const TRUCK_X = -15
export const CHASSIS_TOP = 1.35
/** Half the chassis width (m): an empty chassis is what a box lands on in the lane. */
export const CHASSIS_HALF = 1.25
