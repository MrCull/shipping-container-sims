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
 *
 * `grouped` (#430, the default since ENGINE_VERSION 0.65.0) plans a whole vessel at once ({@link bookLoadCells}): the
 * laden units (export and transshipment) are sorted 20s first, then 40s, each by POD (later ports first) and weight
 * (heavy first), and laid along the bay sections (bay order, hold before deck), each bay up to an even share of the
 * laden boxes (moves, as the crane plan counts them; a twin pair is two, #433), hold first. So a section holds one
 * size except the one where the 20s end (its 20s below its 40s, TT-R07), and the later ports lie lower: a section takes a run of the sorted list, filled tier by tier from the bottom, and a
 * band too large for its section spills into the next. The empties then go on top, one requirement in the bay with
 * the most free cells. Freed and never-used cells are equal: every non-ROB cell is free.
 *
 * A single booking ({@link bookLoadCell}: a late export) under `grouped` (#432) goes into a band of its own profile
 * (`LoadBookingUnit.profile`): on top of a stack whose top load booking has that profile (a lone 20 first completes
 * such a stack's lone aft half), the lowest such stack first (hold before deck, lowest tier, bay, row). With no such
 * stack left, or no profile given, it takes the bottom-up `round-robin` cell, so it is never refused only because its
 * band is full. Under `round-robin` the profile is ignored.
 */
import type { ContainerSize, LoadStowage, ScenarioConfig, VesselConfig } from './types'
import { grossKgOf, type ContainerProps } from './containerProps'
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

/** The booking rule: `vesselPlanning.loadStowage` (#430). */
export type LoadBookingRule = LoadStowage

/** The default load stowage (#430): `round-robin` stays selectable through `vesselPlanning.loadStowage` / `--load-stowage`. */
export const DEFAULT_LOAD_STOWAGE: LoadStowage = 'grouped'

/** The load stowage a scenario plans with. */
export const loadStowageOf = (config: ScenarioConfig): LoadStowage => config.vesselPlanning?.loadStowage ?? DEFAULT_LOAD_STOWAGE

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
  /** The unit's profile key (`scenario/loadProfile.ts`), read by a single `grouped` booking (#432); absent = no band. */
  profile?: string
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
  /** Profile key of the stack's top load booking (#432), or null when unknown or mixed. */
  topProfile: string | null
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
        stacks.set(`${bay}:${row}:${deck}`, { bay, row, deck, next: base, state: 'open', empties: false, loneAft: null, topProfile: null })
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
  /** Profile key of the booked load box (#432), when the caller knows it. */
  profile?: string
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
    const profiles = new Set(top.map((s) => s.profile))
    st.topProfile = profiles.size === 1 ? (top[0].profile ?? null) : null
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
  return (free.rule === 'grouped' && unit.profile !== undefined && bookInBand(free, unit, unit.profile)) || bookBottomUp(free, unit)
}

/** A `grouped` single booking (#432): the lowest stack whose top load booking has the unit's profile, or null. */
function bookInBand(free: LoadFreeCells, unit: LoadBookingUnit, profile: string): LoadBookedCell | null {
  const { spec } = free
  const kind = cellKindOf(unit.boxes)
  const cls = classOf(unit.boxes[0])
  const band = [...free.stacks.values()].filter((st) => st.topProfile === profile && !st.empties)
  const lower = (a: FreeStack, b: FreeStack) => Number(a.deck) - Number(b.deck) || a.next - b.next || a.bay - b.bay || a.row - b.row
  if (kind === 'lone') {
    const done = band.filter((st) => st.loneAft === cls).sort(lower)[0]
    if (done) {
      done.loneAft = null
      return { bay: done.bay, row: done.row, tier: done.next - 1, deck: done.deck, halves: ['fore'] }
    }
  }
  const st = band.filter((s) => hasRoom(spec, s) && stackAccepts(s.state, kind)).sort(lower)[0]
  if (!st) return null
  const tier = st.next
  st.next++
  st.state = stackAccepts(st.state, kind) as StackState
  st.loneAft = kind === 'lone' ? cls : null
  return { bay: st.bay, row: st.row, tier, deck: st.deck, halves: halvesOf(kind) }
}

const halvesOf = (kind: CellKind): CellHalf[] => (kind === 'full' ? [null] : kind === 'pair' ? ['aft', 'fore'] : ['aft'])
const topOf = (spec: VesselClassSpec, st: FreeStack): number => (st.deck ? spec.holdTiers + spec.deckTiers : spec.holdTiers)
const hasRoom = (spec: VesselClassSpec, st: FreeStack): boolean => st.next < topOf(spec, st) && isCellUsable(spec, st.row, st.next)

/** Free cells of a stack from its next tier up. */
function roomOf(spec: VesselClassSpec, st: FreeStack): number {
  let n = 0
  for (let t = st.next; t < topOf(spec, st) && isCellUsable(spec, st.row, t); t++) n++
  return n
}

/**
 * Book every unit of a vessel at once: the cell of each unit (same order), null where no legal cell is left. Under
 * `round-robin` this is {@link bookLoadCell} unit by unit; under `grouped` the whole vessel is planned by profile (see
 * the file comment). `ports` is the port rotation (POD rank: a later port is a higher index).
 */
export function bookLoadCells(free: LoadFreeCells, units: readonly LoadBookingUnit[], ports: readonly string[]): (LoadBookedCell | null)[] {
  if (free.rule === 'round-robin') return units.map((u) => bookLoadCell(free, u))
  const { spec } = free
  const out: (LoadBookedCell | null)[] = units.map(() => null)
  const rank = (u: LoadBookingUnit) => Math.max(0, ports.indexOf(u.boxes[0].props?.pod ?? ''))
  const kg = (u: LoadBookingUnit) => u.boxes.reduce((n, b) => n + (b.props ? grossKgOf(b.props) : 0), 0)
  const kindOf = (i: number) => cellKindOf(units[i].boxes)
  const laden = units.map((_, i) => i).filter((i) => units[i].boxes[0].emptyReq === undefined)
  const order = (a: number, b: number) => rank(units[b]) - rank(units[a]) || kg(units[b]) - kg(units[a]) || a - b
  const kindRank = (k: CellKind) => (k === 'pair' ? 0 : k === 'lone' ? 1 : 2)
  laden.sort((a, b) => kindRank(kindOf(a)) - kindRank(kindOf(b)) || order(a, b))

  // sections in bay order, hold before deck; each bay an even share of the laden boxes (moves, as the crane plan
  // counts them, #433: a share in units put the twin pairs' extra boxes in the first bays), hold first
  const stacks = [...free.stacks.values()]
  const bays = [...new Set(stacks.map((s) => s.bay))].sort((a, b) => a - b)
  const sections: { stacks: FreeStack[]; bay: number }[] = []
  const boxesOf = (i: number) => units[i].boxes.length
  // a cell takes up to two boxes (a twin pair): a soft cap; the stacks themselves bound what a bay takes
  const bayRoom = bays.map((bay) => 2 * stacks.reduce((n, s) => n + (s.bay === bay ? roomOf(spec, s) : 0), 0))
  const share = new Array<number>(bays.length).fill(0)
  let left = laden.reduce((n, i) => n + boxesOf(i), 0)
  for (let open = bays.map((_, i) => i).filter((i) => bayRoom[i] > 0); left > 0 && open.length > 0; ) {
    const each = Math.max(1, Math.floor(left / open.length))
    for (const i of open) {
      const q = Math.min(each, bayRoom[i] - share[i], left)
      share[i] += q
      left -= q
    }
    open = open.filter((i) => share[i] < bayRoom[i])
  }
  bays.forEach((_, i) => {
    for (const deck of [false, true]) sections.push({ stacks: stacks.filter((s) => s.bay === bays[i] && s.deck === deck).sort((a, b) => a.row - b.row), bay: i })
  })

  const place = (i: number, st: FreeStack, kind: CellKind) => {
    const tier = st.next
    st.next++
    st.state = stackAccepts(st.state, kind) as StackState
    st.loneAft = kind === 'lone' ? classOf(units[i].boxes[0]) : null
    out[i] = { bay: st.bay, row: st.row, tier, deck: st.deck, halves: halvesOf(kind) }
  }
  /** The lowest stack of a section that takes `kind` on top (ties: lowest row). */
  const lowest = (section: FreeStack[], kind: CellKind): FreeStack | null => {
    let best: FreeStack | null = null
    for (const st of section) if (!st.empties && hasRoom(spec, st) && stackAccepts(st.state, kind) && (!best || st.next < best.next)) best = st
    return best
  }
  const rest: number[] = []
  let at = 0
  const used = bays.map(() => 0)
  for (const i of laden) {
    const kind = kindOf(i)
    if (kind === 'lone') {
      const cls = classOf(units[i].boxes[0])
      const done = stacks.find((s) => s.loneAft === cls)
      if (done) {
        done.loneAft = null
        out[i] = { bay: done.bay, row: done.row, tier: done.next - 1, deck: done.deck, halves: ['fore'] }
        continue
      }
    }
    let st: FreeStack | null = null
    for (; at < sections.length; at++) {
      if (used[sections[at].bay] >= share[sections[at].bay]) continue
      st = lowest(sections[at].stacks, kind)
      if (st) break
    }
    if (!st) {
      rest.push(i)
      continue
    }
    used[sections[at].bay] += boxesOf(i)
    place(i, st, kind)
  }
  // a unit no bay's share took (a 20 where only 40 stacks are left): the section with room in the bay with the fewest
  // laden boxes so far (ties: bay order, hold first), then bottom-up
  for (const i of rest) {
    const kind = kindOf(i)
    let best: { st: FreeStack; bay: number } | null = null
    for (const s of sections) {
      if (best && used[s.bay] >= used[best.bay]) continue
      const st = lowest(s.stacks, kind)
      if (st) best = { st, bay: s.bay }
    }
    if (best) {
      used[best.bay] += boxesOf(i)
      place(i, best.st, kind)
    } else out[i] = bookBottomUp(free, units[i])
  }
  // empties: the top band, one requirement in the bay with the most free cells
  let req: number | undefined
  units.forEach((u, i) => {
    const r = u.boxes[0].emptyReq
    if (r === undefined) return
    if (r !== req) {
      req = r
      const room = bays.map((bay) => stacks.reduce((n, s) => n + (s.bay === bay ? roomOf(spec, s) : 0), 0))
      free.cursor = bays[room.indexOf(Math.max(...room))] ?? 0
    }
    out[i] = bookBottomUp(free, u)
  })
  return out
}

function bookBottomUp(free: LoadFreeCells, unit: LoadBookingUnit): LoadBookedCell | null {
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
    best.topProfile = unit.profile ?? null
    free.cursor = isEmpty ? bay : (bay + 1) % spec.bays
    const halves: CellHalf[] = kind === 'full' ? [null] : kind === 'pair' ? ['aft', 'fore'] : ['aft']
    return { bay, row: best.row, tier, deck: best.deck, halves }
  }
  return null
}
