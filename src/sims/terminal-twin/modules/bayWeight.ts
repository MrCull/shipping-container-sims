/**
 * How the weight of a vessel sits (#512 part C): pure TS over `BayViewData`, no Vue. The bay viewer shows it when Colour
 * by is Weight: tonnes per stack, quay side against water side, and boxes standing on much lighter ones.
 *
 * Three stows of the same call:
 *  - `arrived`: the boxes staying aboard and every box she brought to discharge;
 *  - `now`: what is in her cells at the time of the data (pass data at the display time, `bayViewDataAt`);
 *  - `sails`: the boxes staying aboard and every box booked to load. A cell booked for an empty that has not been chosen
 *    yet weighs an empty of its size.
 *
 * Limits: the weights of the boxes staying aboard are drawn at random when the scenario starts (`scenario/robBays.ts`), so
 * the balance is only as real as that draw. The sim has no stack weight limits, ballast or stability.
 */
import { tareKgOf } from '../scenario/containerProps'
import { VESSEL_CLASSES, type CellHalf } from '../scenario/vesselClasses'
import type { BayBox, BayPlan, BayViewData } from './bayView'

export type Stow = 'arrived' | 'now' | 'sails'

/** The stow a plan's cross-sections draw: the discharge plan the ship as she arrived, the load plan as she sails. */
export const stowOfPlan = (plan: BayPlan): Stow => (plan === 'discharge' ? 'arrived' : 'sails')

export interface StowedBox {
  slotId: string
  bay: number
  row: number
  tier: number
  half: CellHalf
  grossKg: number
  /** Stays aboard (ROB): never worked at this terminal, and its weight is made up. */
  rob: boolean
}

/** A box is marked when it stands on one lighter than itself by more than this. */
export const HEAVY_ON_LIGHT_KG = 10_000

/** The shade runs from an empty 20 ft box to the heaviest box the sim makes. */
const SHADE_KG = { min: 2_000, max: 32_000 }
export const SHADE_RANGE_T = [SHADE_KG.min / 1000, SHADE_KG.max / 1000] as const

/** Where a weight stands between the lightest and darkest shade, 0 to 1. */
export const shadeOf = (grossKg: number): number => Math.min(1, Math.max(0, (grossKg - SHADE_KG.min) / (SHADE_KG.max - SHADE_KG.min)))

/** The boxes of one stow. A box without a known weight (a save from before spec #106) weighs 0. */
export function stowOf(data: BayViewData, stow: Stow): StowedBox[] {
  const out: StowedBox[] = data.robBoxes.map(({ slotId, bay, row, tier, half, grossKg }) => ({ slotId, bay, row, tier, half, grossKg, rob: true }))
  for (const s of data.slots) {
    const shared = data.shared?.[s.id]
    const discharge = shared ? shared.arrival : s.purpose === 'discharge' ? data.boxes[s.id] : undefined
    const load = shared ? shared.load : s.purpose === 'discharge' ? undefined : data.boxes[s.id]
    const put = (grossKg: number): void => {
      out.push({ slotId: s.id, bay: s.bay, row: s.row, tier: s.tier, half: s.half, grossKg, rob: false })
    }
    const aboard = (b: BayBox | undefined): b is BayBox => b?.custody === 'vesselSlot'
    if (stow === 'arrived') {
      if (discharge) put(discharge.grossKg ?? 0)
    } else if (stow === 'now') {
      const box = [load, discharge].find(aboard)
      if (box) put(box.grossKg ?? 0)
    } else if (load) put(load.grossKg ?? 0)
    else {
      const req = (shared?.slot ?? s).emptyReq
      if (req) put(tareKgOf(req.size, req.isoType?.[2] === 'R'))
    }
  }
  return out
}

export interface Balance {
  totalKg: number
  /** Rows on the quay side (port, internal row 0) and on the water side; the middle row of an odd-row ship is in neither. */
  quayKg: number
  waterKg: number
}

export function balanceOf(boxes: readonly StowedBox[], rows: number): Balance {
  const mid = (rows - 1) / 2
  const b: Balance = { totalKg: 0, quayKg: 0, waterKg: 0 }
  for (const { row, grossKg } of boxes) {
    b.totalKg += grossKg
    if (row < mid) b.quayKg += grossKg
    else if (row > mid) b.waterKg += grossKg
  }
  return b
}

/**
 * The boxes standing directly on one more than 10 t lighter, by slot id, each with the weight of the (lightest) box under it. A 40 ft box stands on both 20 ft halves under
 * it. The lowest tier on deck stands on a hatch cover, not on the box under the cover, so it is never marked.
 */
export function heavyOnLight(boxes: readonly StowedBox[], holdTiers: number): Map<string, number> {
  const at = new Map<string, StowedBox[]>()
  const key = (b: StowedBox, tier: number): string => `${b.bay}:${b.row}:${tier}`
  for (const b of boxes) {
    const k = key(b, b.tier)
    const cell = at.get(k)
    if (cell) cell.push(b)
    else at.set(k, [b])
  }
  const out = new Map<string, number>()
  for (const b of boxes) {
    if (b.tier === holdTiers) continue
    const under = (at.get(key(b, b.tier - 1)) ?? []).filter((u) => u.half === null || b.half === null || u.half === b.half)
    const lightest = Math.min(...under.map((u) => u.grossKg))
    if (b.grossKg - lightest > HEAVY_ON_LIGHT_KG) out.set(b.slotId, lightest)
  }
  return out
}

/** Boxes on much lighter ones: all of them, and those loaded at this call (the others came aboard with a made-up weight). */
export interface HeavyCount {
  all: number
  loadedHere: number
}

export interface BayWeight {
  /** The bay when she sails: balance, and the part of it on deck. */
  bay: Balance
  deckKg: number
  shipNow: Balance
  shipSails: Balance
  /** Boxes on much lighter ones when she sails. */
  heavyInBay: HeavyCount
  heavyOnShip: HeavyCount
  /** The bay with the most of them, the bow-most of equals; null when there are none. */
  worst: { bay: number; count: number } | null
  /** The stow the cross-sections draw (`stowOfPlan`): each stack of the bay, quay side first, the weight in each slot, and its marked slots. */
  drawn: Stow
  stacksKg: number[]
  slotKg: Map<string, number>
  marked: Map<string, number>
}

export function buildBayWeight(data: BayViewData, bay: number, plan: BayPlan): BayWeight {
  const { rows, holdTiers } = VESSEL_CLASSES[data.sizeClass]
  const sails = stowOf(data, 'sails')
  const inBay = sails.filter((b) => b.bay === bay)
  const drawn = stowOfPlan(plan)
  const shown = drawn === 'sails' ? inBay : stowOf(data, drawn).filter((b) => b.bay === bay)
  const heavy = heavyOnLight(sails, holdTiers)
  const heavyBoxes = sails.filter((b) => heavy.has(b.slotId))
  const count = (boxes: readonly StowedBox[]): HeavyCount => ({ all: boxes.length, loadedHere: boxes.filter((b) => !b.rob).length })
  const perBay = new Map<number, number>()
  for (const b of heavyBoxes) perBay.set(b.bay, (perBay.get(b.bay) ?? 0) + 1)
  const [worst] = [...perBay].sort((a, b) => b[1] - a[1] || b[0] - a[0])
  const stacksKg = new Array<number>(rows).fill(0)
  for (const b of shown) stacksKg[b.row] += b.grossKg
  return {
    bay: balanceOf(inBay, rows),
    deckKg: inBay.reduce((n, b) => n + (b.tier >= holdTiers ? b.grossKg : 0), 0),
    shipNow: balanceOf(stowOf(data, 'now'), rows),
    shipSails: balanceOf(sails, rows),
    heavyInBay: count(heavyBoxes.filter((b) => b.bay === bay)),
    heavyOnShip: count(heavyBoxes),
    worst: worst ? { bay: worst[0], count: worst[1] } : null,
    drawn,
    stacksKg,
    slotKg: new Map(shown.map((b) => [b.slotId, b.grossKg])),
    marked: heavyOnLight(shown, holdTiers),
  }
}
