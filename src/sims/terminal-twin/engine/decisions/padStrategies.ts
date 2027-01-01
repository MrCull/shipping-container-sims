/**
 * WTP pad selection: what a free pad costs, and the pass over the list that takes the cheapest. The inspector explains a decision with these same functions (#656).
 */
import type { BlockLoad, ShcDispatchPad, WtpPadSelectionRequest } from './types'

/** `balanced` pad selection (#207): metres of walking one unit of block fill is worth (a block 10 points fuller costs 600 m). [assumed] */
export const BALANCED_FILL_M = 6000
/** `balanced`: metres one queued ASC job of the block is worth. [assumed] */
export const BALANCED_QUEUED_M = 60

export interface PadWeights {
  BALANCED_FILL_M: number
  BALANCED_QUEUED_M: number
}

export const isFreePad = (p: ShcDispatchPad): boolean => p.occupiedBy === null && p.claimedBy === null

/** Plan distance from the box (m). */
export const padDistanceM = (req: WtpPadSelectionRequest, p: ShcDispatchPad): number => Math.abs(p.x - req.x) + Math.abs(p.z - req.z)

/** Metres that `balanced` adds for a full block, and for its queued ASC work. */
export const fillCostM = (load: BlockLoad, w: PadWeights): number => w.BALANCED_FILL_M * load.fill
export const queuedCostM = (load: BlockLoad, w: PadWeights): number => w.BALANCED_QUEUED_M * load.queued

/** Plan distance plus the fill and the queued ASC work of the pad's block (#207); a block without a record adds nothing. */
export const balancedPadCost = (req: WtpPadSelectionRequest, w: PadWeights) => (p: ShcDispatchPad): number => {
  const load = req.blockLoad?.[p.blockId]
  return padDistanceM(req, p) + (load ? fillCostM(load, w) + queuedCostM(load, w) : 0)
}

/** A later pad has to be cheaper by more than this (m) to win from the best one before it. */
export const PAD_TIE_M = 1e-9

/** The free pad with the lowest cost; ties by list order. Each pad is measured against the best one before it, so `PAD_TIE_M` is no order to sort by. */
export function cheapestFreePad(pads: readonly ShcDispatchPad[], costOf: (p: ShcDispatchPad) => number): string | null {
  let best: string | null = null
  let bestCost = Infinity
  for (const p of pads) {
    if (!isFreePad(p)) continue
    const cost = costOf(p)
    if (cost < bestCost - PAD_TIE_M) {
      best = p.id
      bestCost = cost
    }
  }
  return best
}

/** Free pad nearest the box. */
export const nearestFreePad = (req: WtpPadSelectionRequest): string | null => cheapestFreePad(req.wtpPads, (p) => padDistanceM(req, p))

/** Spreads a vessel's discharge over the blocks (the nearest pad sent every box to the blocks by the cranes). */
export const balancedPad = (req: WtpPadSelectionRequest, w: PadWeights = { BALANCED_FILL_M, BALANCED_QUEUED_M }): string | null => cheapestFreePad(req.wtpPads, balancedPadCost(req, w))

/**
 * The block `balanced` picks, but in it the free pad nearest the stacks (highest Z), so that the row behind fills before the one an
 * SHC drives over to reach it. In a row, a pad comes last where the SHC drives over a box to reach it, or where its box would stand in front
 * of a pad still empty (another SHC is on its way there); then the nearest across; ties by list order.
 */
export function balancedStackFirstPad(req: WtpPadSelectionRequest, w?: PadWeights): string | null {
  const picked = balancedPad(req, w)
  const blockId = req.wtpPads.find((p) => p.id === picked)?.blockId
  const inBlock = req.wtpPads.filter((p) => p.blockId === blockId)
  const inTheWay = (p: ShcDispatchPad) => inBlock.some((o) => o.x === p.x && ((o.z < p.z && !isFreePad(o)) || (o.z > p.z && o.occupiedBy === null)))
  const [best] = inBlock
    .filter(isFreePad)
    .sort((a, b) => b.z - a.z || Number(inTheWay(a)) - Number(inTheWay(b)) || Math.abs(a.x - req.x) - Math.abs(b.x - req.x))
  return best?.id ?? null
}
