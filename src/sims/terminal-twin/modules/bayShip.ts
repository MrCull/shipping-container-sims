/**
 * The whole ship at once (#512 part B): pure TS, no Vue. One card per bay, bow first: its cells in the plan shown as one SVG
 * path per state (a ULCV has about 10,000 cells, too many for an element each), its boxes to go over both plans, and the
 * cranes at work there. How late each bay runs comes from the crane plan model.
 */
import { isCellUsable, VESSEL_CLASSES, type SuperstructureKind } from '../scenario/vesselClasses'
import { DEFAULT_ROB_DISPLAY, type RobDisplay } from './colourBy'
import { dataForPlan, slotStatus, stripOf, type BayPlan, type BayViewData, type CellStatus } from './bayView'

/** What a cell of a card says: still to move in the plan shown, on a crane's hook, moved, staying aboard, or empty. */
export type ShipCell = 'toMove' | 'hook' | 'done' | 'aboard' | 'empty'
export const SHIP_CELLS: readonly ShipCell[] = ['toMove', 'hook', 'done', 'aboard', 'empty']

export interface BayCard {
  /** Internal bay index. */
  bay: number
  /** Maritime bay number. */
  number: number
  /** `none`: no box to move in either plan. */
  state: 'none' | 'toGo' | 'finished'
  /** Boxes over both plans. */
  done: number
  total: number
  /** Cranes working a package here now. */
  cranes: string[]
  paths: Record<ShipCell, string>
}

export interface ShipCards {
  /** Drawing units of every card's picture: one per cell. */
  width: number
  height: number
  /** Where the hatch covers are, between deck and hold. */
  hatchY: number
  /** The cards bow first, a group per run of neighbouring bays (#568): one, or three on a ship with its bridge forward. */
  groups: { heading: ShipGroup | null; cards: BayCard[] }[]
}

/** Where a run of bays lies on a ship that has bridge and funnel between its bays. */
export type ShipGroup = 'beforeBridge' | 'between' | 'behindFunnel'
const AFT_OF: Record<SuperstructureKind, ShipGroup> = { bridge: 'between', funnel: 'behindFunnel' }

/** Room for the hatch covers between deck and hold, in cells. */
const HATCH_GAP = 0.7
/** Side of a drawn cell. */
const SIDE = 0.84

/** Two 20 ft halves are one square: the one that says most about the work wins. */
const RANK: Record<CellStatus, number> = { 'in-progress': 3, 'planned-discharge': 2, 'planned-load': 2, done: 1, rob: 0, empty: -1 }
const CELL_OF: Record<CellStatus, ShipCell> = { 'in-progress': 'hook', 'planned-discharge': 'toMove', 'planned-load': 'toMove', done: 'done', rob: 'aboard', empty: 'empty' }

/** State of every position with a box or a job, by `bay:row:tier`; a position not in it is empty. `hide` leaves out the boxes staying aboard, as in the one-bay view. */
export function shipStatuses(raw: BayViewData, plan: BayPlan, rob: RobDisplay = DEFAULT_ROB_DISPLAY): Map<string, CellStatus> {
  const data = dataForPlan(raw, plan)
  const out = new Map<string, CellStatus>()
  if (rob !== 'hide') for (const b of data.robBoxes) out.set(`${b.bay}:${b.row}:${b.tier}`, 'rob')
  for (const s of data.slots) {
    const status = slotStatus(s, data.boxes[s.id], plan)
    if (status === 'empty') continue
    const k = `${s.bay}:${s.row}:${s.tier}`
    const was = out.get(k)
    if (was === undefined || RANK[status] > RANK[was]) out.set(k, status)
  }
  return out
}

export function buildShipCards(data: BayViewData, plan: BayPlan, rob?: RobDisplay): ShipCards {
  const spec = VESSEL_CLASSES[data.sizeClass]
  const statuses = shipStatuses(data, plan, rob)
  const tiers = spec.holdTiers + spec.deckTiers
  const other = new Map(stripOf(data, plan === 'load' ? 'discharge' : 'load').map((e) => [e.bay, e]))
  const strip = stripOf(data, plan)
  const groups: ShipCards['groups'] = [{ heading: strip.some((e) => e.gap) ? 'beforeBridge' : null, cards: [] }]
  for (const e of strip) {
    const paths: Record<ShipCell, string> = { toMove: '', hook: '', done: '', aboard: '', empty: '' }
    for (let tier = 0; tier < tiers; tier++) {
      const y = +(tiers - 1 - tier + (tier < spec.holdTiers ? HATCH_GAP : 0)).toFixed(1)
      for (let row = 0; row < spec.rows; row++) {
        if (!isCellUsable(spec, row, tier)) continue
        paths[CELL_OF[statuses.get(`${e.bay}:${row}:${tier}`) ?? 'empty']] += `M${row} ${y}h${SIDE}v${SIDE}h-${SIDE}z`
      }
    }
    const o = other.get(e.bay)!
    const done = e.done + o.done
    const total = e.total + o.total
    groups[groups.length - 1].cards.push({ bay: e.bay, number: e.number, state: total === 0 ? 'none' : done === total ? 'finished' : 'toGo', done, total, cranes: e.cranes, paths })
    if (e.gap) groups.push({ heading: AFT_OF[e.gap], cards: [] })
  }
  return { width: spec.rows - 1 + SIDE, height: tiers - 1 + HATCH_GAP + SIDE, hatchY: spec.deckTiers - (1 - SIDE) + HATCH_GAP / 2, groups }
}
