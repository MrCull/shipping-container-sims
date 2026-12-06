/**
 * Stack floors (#445): the one place that says where each stack of a vessel starts, for the arrival discharge fill
 * (`bayPlan.ts`) and every load booking (`loadBooking.ts`: `grouped`, `round-robin` and single late bookings). A stack
 * is one bay, row and section (hold or deck). Its floor is the lowest tier a discharge or load box may use, and its
 * starting state is its TT-R07 state there (`open`, `full` or `lone`, see {@link stackAccepts}): what the boxes below
 * the floor (a ROB layer, say) leave it as. Nothing else computes them.
 *
 * The default ({@link hullStackFloors}) is the hull: every stack starts on the hull floor or the hatch cover
 * ({@link stackBaseTier}), open. A layered arrival stow raises the floors over its ROB boxes by handing `planCargo`
 * another {@link StackFloorsFor}.
 */
import type { StackState } from './loadBooking'
import type { VesselConfig } from './types'
import type { RobBox } from './robBays'
import { stackBaseTier, type VesselClassSpec } from './vesselClasses'

/** Where a stack starts: its lowest free tier and its TT-R07 state at that tier. */
export interface StackFloor {
  tier: number
  state: StackState
}

/** A vessel's stack floors, by bay, row and section (`deck` false = hold). */
export type StackFloors = (bay: number, row: number, deck: boolean) => StackFloor

/** The stack floors of one vessel of a plan (`planCargo`'s `stackFloors` option). */
export type StackFloorsFor = (vessel: VesselConfig, spec: VesselClassSpec) => StackFloors

/** Every stack on the hull floor or the hatch cover, open: the floors of a vessel with nothing below its cargo. */
export function hullStackFloors(spec: VesselClassSpec): StackFloors {
  return (_bay, row, deck) => ({ tier: stackBaseTier(spec, row, deck), state: 'open' })
}

/** The default floors of a plan: the hull's. */
export const hullFloorsFor: StackFloorsFor = (_vessel, spec) => hullStackFloors(spec)

/**
 * The floors over a vessel's ROB boxes (#446): a stack with ROB starts on the cell above its top ROB box, in the TT-R07
 * state its ROB leaves (`full` over a 40 ft cell, `lone` over a lone 20 ft half, else `open`); every other stack on the
 * hull. ROB bays (`rob-bays`) are never worked, so their floors are never read.
 */
export function robStackFloors(spec: VesselClassSpec, rob: readonly RobBox[]): StackFloors {
  const hull = hullStackFloors(spec)
  if (rob.length === 0) return hull
  const tops = new Map<string, { tier: number; full: boolean; halves: number }>()
  for (const b of rob) {
    const k = `${b.bay}:${b.row}:${b.deck}`
    const top = tops.get(k) ?? { tier: -1, full: false, halves: 0 }
    if (b.half === null) top.full = true
    if (b.tier > top.tier) Object.assign(top, { tier: b.tier, halves: 0 })
    if (b.tier === top.tier && b.half !== null) top.halves++
    tops.set(k, top)
  }
  return (bay, row, deck) => {
    const top = tops.get(`${bay}:${row}:${deck}`)
    if (!top) return hull(bay, row, deck)
    return { tier: top.tier + 1, state: top.full ? 'full' : top.halves === 1 ? 'lone' : 'open' }
  }
}

/** The floors of a plan's layered ROB (`planCargo` under `layered`), from the ROB boxes of each vessel. */
export const robFloorsFor =
  (rob: (vessel: VesselConfig) => readonly RobBox[]): StackFloorsFor =>
  (vessel, spec) =>
    robStackFloors(spec, rob(vessel))
