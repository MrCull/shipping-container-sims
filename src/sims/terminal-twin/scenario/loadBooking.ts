/**
 * Load booking (#429): the one function that picks the cell for a load booking, used by the bay-plan generator
 * (every export, transshipment and empties booking of a vessel) and by a late export a truck delivers after the run
 * started (`engine/subsystems/landside.ts`). Callers hand over a vessel's free cells ({@link LoadFreeCells}) and the
 * unit to book (one 40, one 20 or a twin pair of 20s, each box with its stored properties); {@link bookLoadCell}
 * returns the cell and records the booking in the free cells. The rule lives here only, chosen by
 * `LoadFreeCells.rule`, so a later rule (profile bands, spec #425) changes this file and not its callers.
 *
 * `round-robin` (today's rule): the bays are tried in turn from a cursor; in a bay the lowest cell whose stack takes
 * the unit on top (hold before deck, lowest tier, lowest row), so every stack fills bottom-up and TT-R07 holds (no 20
 * on a 40, no 40 on a lone half). A lone 20 first completes a lone aft half of the same booking class. A box that is
 * not an empty never goes on a stack holding an empties booking. The cursor moves to the next bay after each booking
 * except an empties one (the empties of a requirement share a bay: one package).
 */
import type { ContainerSize, VesselConfig } from './types'
import type { ContainerProps } from './containerProps'
import { isCellUsable, stackBaseTier, vesselClass, type CellHalf, type VesselClassSpec } from './vesselClasses'

/** What a cell of a stack holds: two 20 ft halves, a 40 ft box (or HC), or a single 20 ft half. */
export type CellKind = 'pair' | 'full' | 'lone'
/** Stowage state of a stack, bottom up: twin-20 cells only (`open`), then 40 ft cells (`full`) or lone halves (`lone`). */
export type StackState = 'open' | 'full' | 'lone'

/** The state after `kind` goes on top of a stack in `state`, or null when that would put a 20 on a 40 or a 40 on a lone half. */
export function stackAccepts(state: StackState, kind: CellKind): StackState | null {
  if (state === 'open') return kind === 'pair' ? 'open' : kind
  return state === kind ? state : null
}

export function cellKindOf(boxes: readonly { size: ContainerSize }[]): CellKind {
  return boxes[0].size !== '20' ? 'full' : boxes.length === 2 ? 'pair' : 'lone'
}

/** The booking rule. Only `round-robin` today. */
export type LoadBookingRule = 'round-robin'

/** One box of a unit to book: its size, its booking purpose, the empties requirement it fills, and its stored properties. */
export interface LoadBookingBox {
  size: ContainerSize
  purpose: 'load' | 'transshipment'
  /** Index in `VesselConfig.empties` for an empties booking; absent for an export or transshipment box. */
  emptyReq?: number
  /** Stored properties (POD, weight, laden or empty), drawn before the booking. Absent for an empties requirement. */
  props?: ContainerProps
}

/** A unit takes one cell: one 40 ft box, one 20 ft box, or two 20 ft boxes (aft, fore). */
export interface LoadBookingUnit {
  boxes: readonly LoadBookingBox[]
}

/** The booked cell, with the half each box of the unit takes (null for a 40 ft box). */
export interface LoadBookedCell {
  bay: number
  row: number
  tier: number
  deck: boolean
  halves: CellHalf[]
}

interface FreeStack {
  bay: number
  row: number
  deck: boolean
  /** Next free tier of the stack (bottom-up). */
  next: number
  state: StackState
  /** The stack holds an empties booking. */
  empties: boolean
  /** The top cell holds a lone aft 20 of this booking class (see {@link classOf}), or null. */
  loneAft: string | null
}

/** A vessel's free cells for load bookings, and the rule that books into them. Built by {@link planningFreeCells} or {@link loadFreeCellsOf}. */
export interface LoadFreeCells {
  readonly rule: LoadBookingRule
  readonly spec: VesselClassSpec
  /** Non-ROB stacks by `bay:row:deck`. */
  readonly stacks: Map<string, FreeStack>
  /** The bay tried first by the next booking. */
  cursor: number
}

const classOf = (b: LoadBookingBox): string => (b.emptyReq !== undefined ? `empty:${b.emptyReq}` : b.purpose)

function emptyStacks(spec: VesselClassSpec, robBays: readonly number[]): Map<string, FreeStack> {
  const stacks = new Map<string, FreeStack>()
  for (let bay = 0; bay < spec.bays; bay++) {
    if (robBays.includes(bay)) continue
    for (const deck of [false, true])
      for (let row = 0; row < spec.rows; row++) {
        const base = stackBaseTier(spec, row, deck)
        if (base >= (deck ? spec.holdTiers + spec.deckTiers : spec.holdTiers) || !isCellUsable(spec, row, base)) continue
        stacks.set(`${bay}:${row}:${deck}`, { bay, row, deck, next: base, state: 'open', empties: false, loneAft: null })
      }
  }
  return stacks
}

/** Free cells of a vessel with no load booking yet (the bay-plan generator): every non-ROB cell. */
export function planningFreeCells(spec: VesselClassSpec, robBays: readonly number[], rule: LoadBookingRule = 'round-robin'): LoadFreeCells {
  return { rule, spec, stacks: emptyStacks(spec, robBays), cursor: 0 }
}

/** The fields of a vessel slot the free cells are read from. */
export type BookedSlotView = {
  bay: number
  row: number
  tier: number
  deck: boolean
  half: CellHalf
  purpose: 'discharge' | 'load' | 'transshipment'
  loadPurpose?: 'load' | 'transshipment'
  emptyReq?: { index: number }
}

/**
 * Free cells of a vessel that already has load bookings (a late export): each stack continues above its highest load
 * booking (discharge-only cells count as free, #203); the cursor starts at the bay with the fewest load bookings.
 */
export function loadFreeCellsOf(
  sizeClass: VesselConfig['sizeClass'],
  slots: readonly BookedSlotView[],
  robBays: readonly number[] = [],
  rule: LoadBookingRule = 'round-robin',
): LoadFreeCells {
  const spec = vesselClass(sizeClass)
  const stacks = emptyStacks(spec, robBays)
  const perBay = new Array<number>(spec.bays).fill(0)
  const booked = new Map<string, BookedSlotView[]>()
  for (const s of slots) {
    const purpose = s.loadPurpose ?? (s.purpose === 'discharge' ? null : s.purpose)
    if (purpose === null) continue
    perBay[s.bay]++
    const k = `${s.bay}:${s.row}:${s.deck}`
    booked.set(k, [...(booked.get(k) ?? []), s])
  }
  for (const [k, list] of booked) {
    const st = stacks.get(k)
    if (!st) continue
    const base = st.next
    st.next = list.reduce((m, s) => Math.max(m, s.tier + 1), base)
    st.empties = list.some((s) => s.emptyReq)
    let state: StackState | null = 'open'
    for (let t = base; t < st.next && state; t++) {
      const halves = list.filter((s) => s.tier === t)
      state = stackAccepts(state, halves[0]?.half === null ? 'full' : halves.length === 2 ? 'pair' : 'lone')
    }
    st.state = state ?? 'full'
    if (!state) st.next = Infinity // a stack that already breaks TT-R07 takes nothing more
    const top = list.filter((s) => s.tier === st.next - 1)
    if (top.length === 1 && top[0].half === 'aft') {
      const p = top[0]
      st.loneAft = classOf({ size: '20', purpose: p.loadPurpose ?? (p.purpose as 'load' | 'transshipment'), emptyReq: p.emptyReq?.index })
    }
  }
  const order = [...perBay.keys()].filter((b) => !robBays.includes(b)).sort((a, b) => perBay[a] - perBay[b] || a - b)
  return { rule, spec, stacks, cursor: order[0] ?? 0 }
}

/**
 * Book one unit into a vessel's free cells: returns the cell (and each box's half) and records the booking, or null
 * when no legal cell is left. The rule is `free.rule`; see the file comment.
 */
export function bookLoadCell(free: LoadFreeCells, unit: LoadBookingUnit): LoadBookedCell | null {
  const { spec } = free
  const kind = cellKindOf(unit.boxes)
  const cls = classOf(unit.boxes[0])
  const isEmpty = unit.boxes[0].emptyReq !== undefined
  if (kind === 'lone') {
    let done: FreeStack | null = null
    for (const st of free.stacks.values())
      if (st.loneAft === cls && (!done || (st.bay - done.bay || Number(st.deck) - Number(done.deck) || st.next - done.next || st.row - done.row) < 0)) done = st
    if (done) {
      done.loneAft = null
      return { bay: done.bay, row: done.row, tier: done.next - 1, deck: done.deck, halves: ['fore'] }
    }
  }
  for (let tries = 0; tries < spec.bays; tries++) {
    const bay = (free.cursor + tries) % spec.bays
    let best: FreeStack | null = null
    for (const st of free.stacks.values()) {
      if (st.bay !== bay || (st.empties && !isEmpty)) continue
      if (st.next >= (st.deck ? spec.holdTiers + spec.deckTiers : spec.holdTiers) || !isCellUsable(spec, st.row, st.next)) continue
      if (!stackAccepts(st.state, kind)) continue
      if (!best || (Number(st.deck) - Number(best.deck) || st.next - best.next || st.row - best.row) < 0) best = st
    }
    if (!best) continue
    const tier = best.next
    best.next++
    best.state = stackAccepts(best.state, kind) as StackState
    best.empties ||= isEmpty
    best.loneAft = kind === 'lone' ? cls : null
    free.cursor = isEmpty ? bay : (bay + 1) % spec.bays
    const halves: CellHalf[] = kind === 'full' ? [null] : kind === 'pair' ? ['aft', 'fore'] : ['aft']
    return { bay, row: best.row, tier, deck: best.deck, halves }
  }
  return null
}
