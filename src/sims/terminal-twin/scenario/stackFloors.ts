/**
 * Stack floors (#445): the one place that says where each stack of a vessel starts, for the arrival discharge fill
 * (`bayPlan.ts`) and every load booking (`loadBooking.ts`: `grouped`, `round-robin` and single late bookings). A stack
 * is one bay, row and section (hold or deck). Its floor is the lowest tier a discharge or load box may use, and its
 * starting state is its TT-R07 state there (`open`, `full` or `lone`, see {@link stackAccepts}): what the boxes below
 * the floor (a ROB layer, say) leave it as. Nothing else computes them: the top ROB tier of a stack ({@link robTopsOf})
 * is read here by the floors, by the discharge fill and by the engine's `rob.floor` invariant.
 *
 * The default ({@link hullStackFloors}) is the hull: every stack starts on the hull floor or the hatch cover
 * ({@link stackBaseTier}), open. A layered arrival stow raises the floors over its ROB boxes ({@link robStackFloors}).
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

/**
 * The stack floors of one vessel of a plan (`planCargo`'s `stackFloors` option, for tests). It is handed the plan's own
 * floors (the hull's, or the ROB floors under the layered arrival stow) and returns the floors to plan with, so an
 * override composes with the ROB floors rather than silently dropping them.
 */
export type StackFloorsFor = (vessel: VesselConfig, spec: VesselClassSpec, floors: StackFloors) => StackFloors

/** The key of a stack: its bay, row and section (`deck` false = hold). */
export const stackKey = (bay: number, row: number, deck: boolean): string => `${bay}:${row}:${deck}`

/** Every stack on the hull floor or the hatch cover, open: the floors of a vessel with nothing below its cargo. */
export function hullStackFloors(spec: VesselClassSpec): StackFloors {
  return (_bay, row, deck) => ({ tier: stackBaseTier(spec, row, deck), state: 'open' })
}

/** The top of a stack's ROB: its highest tier, whether a 40 ft ROB cell lies in the stack, and the halves on the top tier. */
export interface RobTop {
  tier: number
  full: boolean
  halves: number
}

const robTopsCache = new WeakMap<readonly RobBox[], ReadonlyMap<string, RobTop>>()
const NO_TOPS: ReadonlyMap<string, RobTop> = new Map()

/** The ROB top of each stack of a vessel, by {@link stackKey}; cached per ROB list (ROB never moves). */
export function robTopsOf(rob: readonly RobBox[] | undefined): ReadonlyMap<string, RobTop> {
  if (!rob || rob.length === 0) return NO_TOPS
  const cached = robTopsCache.get(rob)
  if (cached) return cached
  const tops = new Map<string, RobTop>()
  for (const b of rob) {
    const k = stackKey(b.bay, b.row, b.deck)
    const top = tops.get(k) ?? { tier: -1, full: false, halves: 0 }
    if (b.half === null) top.full = true
    if (b.tier > top.tier) Object.assign(top, { tier: b.tier, halves: 0 })
    if (b.tier === top.tier && b.half !== null) top.halves++
    tops.set(k, top)
  }
  robTopsCache.set(rob, tops)
  return tops
}

/**
 * The floors over a vessel's ROB boxes (#446): a stack with ROB starts on the cell above its top ROB box, in the TT-R07
 * state its ROB leaves (`full` over a 40 ft cell, `lone` over a lone 20 ft half, else `open`); every other stack on the
 * hull. ROB bays (`rob-bays`) are never worked, so their floors are never read.
 */
export function robStackFloors(spec: VesselClassSpec, rob: readonly RobBox[]): StackFloors {
  const hull = hullStackFloors(spec)
  if (rob.length === 0) return hull
  const tops = robTopsOf(rob)
  return (bay, row, deck) => {
    const top = tops.get(stackKey(bay, row, deck))
    if (!top) return hull(bay, row, deck)
    return { tier: top.tier + 1, state: top.full ? 'full' : top.halves === 1 ? 'lone' : 'open' }
  }
}
