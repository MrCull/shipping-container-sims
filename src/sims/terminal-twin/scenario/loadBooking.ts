/**
 * Load booking (#429): the one function that picks the cell for a load booking, used by the bay-plan generator
 * (every export, transshipment and empties booking of a vessel) and by a late export a truck delivers after the run
 * started (`engine/subsystems/landside.ts`). Callers hand over a vessel's free cells ({@link LoadFreeCells}) and the
 * unit to book (one 40, one 20 or a twin pair of 20s, each box with its stored properties); {@link bookLoadCell}
 * returns the cell and records the booking in the free cells. The rule lives here only, chosen by
 * `LoadFreeCells.rule`, so a later rule changes this file and not its callers.
 *
 * `round-robin` (the 0.64.0 rule): the bays are tried in turn from a cursor; in a bay the lowest cell whose stack takes
 * the unit on top (hold before deck, lowest tier, lowest row), so every stack fills bottom-up and TT-R07 holds (no 20
 * on a 40, no 40 on a lone half). A lone 20 first completes a lone aft half of the same booking class. A box that is
 * not an empty never goes on a stack holding an empties booking. The cursor moves to the next bay after each booking
 * except an empties one (the empties of a requirement share a bay: one package).
 *
 * `grouped` (#430, the default since ENGINE_VERSION 0.65.0) plans a whole vessel at once ({@link bookLoadCells}): the
 * laden units (export and transshipment) are sorted 20s first, then 40s, each by POD (later ports first), twin pairs
 * before lone 20s of the same POD, and weight (heavy first), so each profile is one run of the list. The runs are laid
 * along the bay sections (bay order, hold before deck), each bay up to its share of the laden boxes (moves, as the
 * crane plan counts them; a twin pair is two, #433), hold first. The shares level each bay's discharge plus load moves
 * (#437, 0.70.0): a bay with more discharge gets fewer loads. So a section holds one size except the one where the
 * 20s end (its 20s below its 40s, TT-R07), and the later ports lie lower: a section takes a run of the sorted list,
 * filled tier by tier from the bottom, and a band too large for its section spills into the next. A lone 20 completes
 * a lone aft half of its own POD (and class); a lone aft half of another POD only as a last resort, when no stack takes
 * a new lone 20 (0.69.0). The empties then go on top, one requirement in the bay with the most free cells. Freed and
 * never-used cells are equal: every non-ROB cell is free.
 *
 * A single booking ({@link bookLoadCell}: a late export) under `grouped` (#432) goes into a band of its own profile
 * (`LoadBookingUnit.profile`): on top of a stack whose top load booking has that profile (a lone 20 first completes
 * such a stack's lone aft half), the lowest such stack first (hold before deck, lowest tier, bay, row). With no such
 * stack left, or no profile given, it takes the bottom-up `round-robin` cell, so it is never refused only because its
 * band is full. Under `round-robin` the profile is ignored.
 */
import type { ContainerSize, LoadStowage, ScenarioConfig, VesselConfig } from './types'
import { grossKgOf, type ContainerProps } from './containerProps'
import { isCellUsable, vesselClass, type CellHalf, type VesselClassSpec } from './vesselClasses'
import { hullStackFloors, stackKey, type StackFloors } from './stackFloors'
import { podRank } from '../engine/vesselOrdering'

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

/** Every load stowage (`vesselPlanning.loadStowage`, `--load-stowage`), checked by the scenario validator and the CLI. */
export const LOAD_STOWAGES: readonly LoadStowage[] = ['tier-first', 'grouped', 'round-robin']

export const isLoadStowage = (v: unknown): v is LoadStowage => (LOAD_STOWAGES as readonly unknown[]).includes(v)

/** The default load stowage (#448): `grouped` and `round-robin` stay selectable through `vesselPlanning.loadStowage` / `--load-stowage`. */
export const DEFAULT_LOAD_STOWAGE: LoadStowage = 'tier-first'

/** The load stowages that read a unit's profile (#432): a single booking goes into its band first, twin 20s pair by POD. */
export const byProfileStowage = (rule: LoadStowage): boolean => rule !== 'round-robin'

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
  /** POD of that lone aft 20 (null when unknown or an empty), so a lone 20 completes a half of its own POD first. */
  loneAftPod: string | null
  /**
   * A lone aft 20 below the top was left without its fore half (#439): a fore half above it would float, so no lone aft
   * higher in the stack is completed any more.
   */
  foreGap: boolean
  /** Profile key of the stack's top load booking (#432), or null when unknown or mixed. */
  topProfile: string | null
}

/** A vessel's free cells for load bookings, and the rule that books into them. Built by {@link planningFreeCells} or {@link loadFreeCellsOf}. */
export interface LoadFreeCells {
  readonly rule: LoadStowage
  readonly spec: VesselClassSpec
  /** Non-ROB stacks by `bay:row:deck`. */
  readonly stacks: Map<string, FreeStack>
  /** The bay tried first by the next booking. */
  cursor: number
  /** Load bookings per bay (by bay number), when known: a `tier-first` single booking tries the bay with the fewest first. */
  bookings?: number[]
}

const classOf = (b: LoadBookingBox): string => (b.emptyReq !== undefined ? `empty:${b.emptyReq}` : b.purpose)
const podOf = (b: LoadBookingBox): string | null => b.props?.pod ?? null
/** POD of a profile key (`POD|L|40`), or null. */
const podOfProfile = (profile: string | undefined): string | null => (profile ? profile.split('|')[0] : null)

/** Every non-ROB stack with room, each from its floor tier and starting state ({@link StackFloors}, #445). */
function emptyStacks(spec: VesselClassSpec, robBays: readonly number[], floors: StackFloors): Map<string, FreeStack> {
  const stacks = new Map<string, FreeStack>()
  for (let bay = 0; bay < spec.bays; bay++) {
    if (robBays.includes(bay)) continue
    for (const deck of [false, true])
      for (let row = 0; row < spec.rows; row++) {
        const { tier: base, state } = floors(bay, row, deck)
        if (base >= topOf(spec, { deck }) || !isCellUsable(spec, row, base)) continue
        stacks.set(stackKey(bay, row, deck), { bay, row, deck, next: base, state, empties: false, loneAft: null, loneAftPod: null, foreGap: false, topProfile: null })
      }
  }
  return stacks
}

/** Free cells of a vessel with no load booking yet (the bay-plan generator): every non-ROB cell above its stack's floor. */
export function planningFreeCells(
  spec: VesselClassSpec,
  robBays: readonly number[],
  rule: LoadStowage = 'round-robin',
  floors: StackFloors = hullStackFloors(spec),
): LoadFreeCells {
  return { rule, spec, stacks: emptyStacks(spec, robBays, floors), cursor: 0 }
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
 * booking (discharge-only cells count as free, #203), or from its floor (`floors`, #445) with none; the cursor starts at the bay with the fewest load bookings.
 */
export function loadFreeCellsOf(
  sizeClass: VesselConfig['sizeClass'],
  slots: readonly BookedSlotView[],
  robBays: readonly number[] = [],
  rule: LoadStowage = 'round-robin',
  floors?: StackFloors,
): LoadFreeCells {
  const spec = vesselClass(sizeClass)
  const stacks = emptyStacks(spec, robBays, floors ?? hullStackFloors(spec))
  const perBay = new Array<number>(spec.bays).fill(0)
  const booked = new Map<string, BookedSlotView[]>()
  for (const s of slots) {
    const purpose = s.loadPurpose ?? (s.purpose === 'discharge' ? null : s.purpose)
    if (purpose === null) continue
    perBay[s.bay]++
    const k = stackKey(s.bay, s.row, s.deck)
    booked.set(k, [...(booked.get(k) ?? []), s])
  }
  for (const [k, list] of booked) {
    const st = stacks.get(k)
    if (!st) continue
    const base = st.next
    st.next = list.reduce((m, s) => Math.max(m, s.tier + 1), base)
    st.empties = list.some((s) => s.emptyReq)
    let state: StackState | null = st.state
    for (let t = base; t < st.next && state; t++) {
      const halves = list.filter((s) => s.tier === t)
      state = stackAccepts(state, halves[0]?.half === null ? 'full' : halves.length === 2 ? 'pair' : 'lone')
      if (t < st.next - 1 && halves.length === 1 && halves[0].half !== null) st.foreGap = true
    }
    st.state = state ?? 'full'
    if (!state) st.next = Infinity // a stack that already breaks TT-R07 takes nothing more
    const top = list.filter((s) => s.tier === st.next - 1)
    const profiles = new Set(top.map((s) => s.profile))
    st.topProfile = profiles.size === 1 ? (top[0].profile ?? null) : null
    if (top.length === 1 && top[0].half === 'aft' && !st.foreGap) {
      const p = top[0]
      st.loneAft = classOf({ size: '20', purpose: p.loadPurpose ?? (p.purpose as 'load' | 'transshipment'), emptyReq: p.emptyReq?.index })
      st.loneAftPod = podOfProfile(p.profile)
    }
  }
  const order = [...perBay.keys()].filter((b) => !robBays.includes(b)).sort((a, b) => perBay[a] - perBay[b] || a - b)
  return { rule, spec, stacks, cursor: order[0] ?? 0, bookings: perBay }
}

/**
 * Book one unit into a vessel's free cells: returns the cell (and each box's half) and records the booking, or null
 * when no legal cell is left. The rule is `free.rule`; see the file comment.
 */
export function bookLoadCell(free: LoadFreeCells, unit: LoadBookingUnit): LoadBookedCell | null {
  const band = byProfileStowage(free.rule) && unit.profile !== undefined && bookInBand(free, unit, unit.profile)
  if (band) return band
  return free.rule === 'tier-first' ? bookLowestFree(free, unit) : bookBottomUp(free, unit)
}

/** Distance of a row from the vessel's centreline (rows nearest it are filled first under `tier-first`). */
const offCentre = (spec: VesselClassSpec, row: number): number => Math.abs(2 * row - (spec.rows - 1))

/** `tier-first` order of two stacks in one bay: hold before deck, lowest next tier, row nearest the centreline, lowest row. */
const tierFirstOrder = (spec: VesselClassSpec) => (a: FreeStack, b: FreeStack) =>
  Number(a.deck) - Number(b.deck) || a.next - b.next || offCentre(spec, a.row) - offCentre(spec, b.row) || a.row - b.row

/**
 * The first stack of `bay` in {@link tierFirstOrder} that takes a cell of `kind` on top (an empties stack only for an
 * empties unit), or null.
 */
function tierFirstStackIn(spec: VesselClassSpec, stacks: Iterable<FreeStack>, bay: number, kind: CellKind, isEmpty: boolean): FreeStack | null {
  const order = tierFirstOrder(spec)
  let best: FreeStack | null = null
  for (const st of stacks)
    if (st.bay === bay && !(st.empties && !isEmpty) && hasRoom(spec, st) && stackAccepts(st.state, kind) && (!best || order(st, best) < 0)) best = st
  return best
}

/**
 * A `tier-first` single booking with no band left (#448): the lowest free cell of the bay with the fewest load bookings
 * that takes the unit (hold before deck, lowest tier, row nearest the centreline); a lone 20 first completes a lone aft
 * half of its own POD, then any. Null only when no stack of any bay takes the unit.
 */
function bookLowestFree(free: LoadFreeCells, unit: LoadBookingUnit): LoadBookedCell | null {
  const { spec } = free
  const kind = cellKindOf(unit.boxes)
  const cls = classOf(unit.boxes[0])
  const isEmpty = unit.boxes[0].emptyReq !== undefined
  if (kind === 'lone') {
    const done = loneAftFor(free.stacks.values(), cls, podOf(unit.boxes[0]))
    if (done) return completeLoneAft(done)
  }
  const bays = [...new Set([...free.stacks.values()].map((s) => s.bay))].sort((a, b) => (free.bookings?.[a] ?? 0) - (free.bookings?.[b] ?? 0) || a - b)
  for (const bay of bays) {
    const best = tierFirstStackIn(spec, free.stacks.values(), bay, kind, isEmpty)
    if (best) {
      if (free.bookings) free.bookings[bay]++
      return stackOn(best, unit, kind)
    }
  }
  const last = kind === 'lone' ? loneAftFor(free.stacks.values(), cls) : null
  return last ? completeLoneAft(last) : null
}

const halvesOf = (kind: CellKind): CellHalf[] => (kind === 'full' ? [null] : kind === 'pair' ? ['aft', 'fore'] : ['aft'])
const topOf = (spec: VesselClassSpec, st: { deck: boolean }): number => (st.deck ? spec.holdTiers + spec.deckTiers : spec.holdTiers)
const hasRoom = (spec: VesselClassSpec, st: FreeStack): boolean => st.next < topOf(spec, st) && isCellUsable(spec, st.row, st.next)

/** Free cells of a stack from its next tier up. */
function roomOf(spec: VesselClassSpec, st: FreeStack): number {
  let n = 0
  for (let t = st.next; t < topOf(spec, st) && isCellUsable(spec, st.row, t); t++) n++
  return n
}

/** Free cells of one bay, over all its stacks. */
const bayRoomOf = (spec: VesselClassSpec, stacks: readonly FreeStack[], bay: number): number =>
  stacks.reduce((n, s) => n + (s.bay === bay ? roomOf(spec, s) : 0), 0)

/** Put a lone 20 in the fore half of a stack's lone aft top cell. */
function completeLoneAft(st: FreeStack): LoadBookedCell {
  st.loneAft = null
  st.loneAftPod = null
  return { bay: st.bay, row: st.row, tier: st.next - 1, deck: st.deck, halves: ['fore'] }
}

/** Put a unit on top of a stack (the stack must take it: {@link hasRoom}, {@link stackAccepts}). */
function stackOn(st: FreeStack, unit: LoadBookingUnit, kind: CellKind): LoadBookedCell {
  const tier = st.next
  st.next++
  st.state = stackAccepts(st.state, kind) as StackState
  st.empties ||= unit.boxes[0].emptyReq !== undefined
  // a lone 20 on a lone aft half that is still open leaves that half's fore empty for good (#439)
  st.foreGap ||= kind === 'lone' && st.loneAft !== null
  const completable = kind === 'lone' && !st.foreGap
  st.loneAft = completable ? classOf(unit.boxes[0]) : null
  st.loneAftPod = completable ? podOf(unit.boxes[0]) : null
  st.topProfile = unit.profile ?? null
  return { bay: st.bay, row: st.row, tier, deck: st.deck, halves: halvesOf(kind) }
}

/** The lone aft half a lone 20 of `cls` completes: of `pod` when given (`undefined` = any POD) in a stack `ok` takes, lowest (bay, deck, tier, row) first. */
function loneAftFor(stacks: Iterable<FreeStack>, cls: string, pod?: string | null, ok: (st: FreeStack) => boolean = () => true): FreeStack | null {
  let done: FreeStack | null = null
  for (const st of stacks)
    if (st.loneAft === cls && (pod === undefined || st.loneAftPod === pod) && ok(st))
      if (!done || (st.bay - done.bay || Number(st.deck) - Number(done.deck) || st.next - done.next || st.row - done.row) < 0) done = st
  return done
}

/** A `grouped` single booking (#432): the lowest stack whose top load booking has the unit's profile, or null. */
function bookInBand(free: LoadFreeCells, unit: LoadBookingUnit, profile: string): LoadBookedCell | null {
  const { spec } = free
  const kind = cellKindOf(unit.boxes)
  const band = [...free.stacks.values()].filter((st) => st.topProfile === profile && !st.empties)
  const lower = (a: FreeStack, b: FreeStack) => Number(a.deck) - Number(b.deck) || a.next - b.next || a.bay - b.bay || a.row - b.row
  if (kind === 'lone') {
    const done = band.filter((st) => st.loneAft === classOf(unit.boxes[0])).sort(lower)[0]
    if (done) return completeLoneAft(done)
  }
  const st = band.filter((s) => hasRoom(spec, s) && stackAccepts(s.state, kind)).sort(lower)[0]
  return st ? stackOn(st, unit, kind) : null
}

/**
 * Book every unit of a vessel at once: the cell of each unit (same order), null where no legal cell is left. Under
 * `round-robin` this is {@link bookLoadCell} unit by unit; under `grouped` the whole vessel is planned by profile (see
 * the file comment): the laden units first ({@link bookLaden}), then the empties ({@link bookEmpties}). `ports` is the
 * port rotation (POD rank: a later port is a higher index); `discharge` the vessel's discharge moves per bay (by bay
 * number; absent = none), which `grouped` sets each bay's laden share against (#437).
 */
export function bookLoadCells(
  free: LoadFreeCells,
  units: readonly LoadBookingUnit[],
  ports: readonly string[],
  discharge: readonly number[] = [],
): (LoadBookedCell | null)[] {
  if (free.rule === 'round-robin') return units.map((u) => bookLoadCell(free, u))
  const out: (LoadBookedCell | null)[] = units.map(() => null)
  if (free.rule === 'tier-first') bookLadenTierFirst(free, units, { ports, discharge }, out)
  else bookLaden(free, units, { ports, discharge }, out)
  bookEmpties(free, units, out)
  return out
}

/**
 * Each bay's share of `boxes` laden boxes (moves, as the crane plan counts them, #433: a share in units put the twin
 * pairs' extra boxes in the first bays), by bay number, set against the bay's discharge moves (#437): each box goes to
 * the open bay with the fewest moves so far (discharge plus share; ties: bay order), so a bay with more discharge gets
 * fewer loads and the bays' total moves come out as even as the cargo allows. With no discharge this is an even split,
 * leftovers to the first bays. Capped by the bay's room (a cell takes up to two boxes, a twin pair: a soft cap; the
 * stacks themselves bound what a bay takes).
 */
/** A bay's moves: its discharge moves plus `load[bay]` load boxes (#437; a bay with no discharge entry has none). */
const bayMoves = (discharge: readonly number[], load: readonly number[], bay: number): number => (discharge[bay] ?? 0) + load[bay]

function bayShares(free: LoadFreeCells, bays: readonly number[], boxes: number, discharge: readonly number[]): number[] {
  const stacks = [...free.stacks.values()]
  const share = new Array<number>(free.spec.bays).fill(0)
  const room = new Array<number>(free.spec.bays).fill(0)
  for (const bay of bays) room[bay] = 2 * bayRoomOf(free.spec, stacks, bay)
  const moves = (b: number) => bayMoves(discharge, share, b)
  for (let left = boxes; left > 0; left--) {
    let pick = -1
    for (const b of bays) if (share[b] < room[b] && (pick < 0 || moves(b) < moves(pick))) pick = b
    if (pick < 0) break
    share[pick]++
  }
  return share
}

/** What `grouped` plans a vessel's laden load against: the port rotation (POD rank) and the discharge moves per bay. */
interface VesselLoadContext {
  ports: readonly string[]
  discharge: readonly number[]
}

/**
 * The laden units (export and transshipment) of a vessel, by index, in stow order: size (20s first), then POD (later
 * first), twin pairs before lone 20s, then weight (heavy first). Under `grouped` each profile is one run of the list;
 * under `tier-first` the list fills each bay lowest tier first.
 */
function sortedLaden(units: readonly LoadBookingUnit[], ports: readonly string[]): number[] {
  const rank = (u: LoadBookingUnit) => podRank(ports, u.boxes[0].props?.pod)
  const kg = (u: LoadBookingUnit) => u.boxes.reduce((n, b) => n + (b.props ? grossKgOf(b.props) : 0), 0)
  const kindOf = (i: number) => cellKindOf(units[i].boxes)
  const sizeRank = (k: CellKind) => (k === 'full' ? 1 : 0)
  return units
    .map((_, i) => i)
    .filter((i) => units[i].boxes[0].emptyReq === undefined)
    .sort(
      (a, b) =>
        sizeRank(kindOf(a)) - sizeRank(kindOf(b)) ||
        rank(units[b]) - rank(units[a]) ||
        Number(kindOf(a) === 'lone') - Number(kindOf(b) === 'lone') ||
        kg(units[b]) - kg(units[a]) ||
        a - b,
    )
}

/**
 * The `tier-first` laden pass (#448): the sorted laden list ({@link sortedLaden}) is dealt over the bays, each unit to
 * the bay furthest under its share (the `grouped` shares, #437; ties: bay order), so each bay's list keeps the sort
 * order. In its bay a unit takes the lowest stack that takes it (hold before deck, lowest tier, row nearest the
 * centreline); a lone 20 first completes a lone aft half of its own POD there. So each bay fills the hold tier by tier
 * across every row, then the deck, twin 20s below 40s, later PODs and heavier boxes lower. A unit no bay under its share
 * takes goes to the bay with the fewest moves that takes it, then bottom-up.
 */
function bookLadenTierFirst(free: LoadFreeCells, units: readonly LoadBookingUnit[], { ports, discharge }: VesselLoadContext, out: (LoadBookedCell | null)[]): void {
  const { spec } = free
  const stacks = [...free.stacks.values()]
  const bays = [...new Set(stacks.map((s) => s.bay))].sort((a, b) => a - b)
  const laden = sortedLaden(units, ports)
  const boxesOf = (i: number) => units[i].boxes.length
  const share = bayShares(free, bays, laden.reduce((n, i) => n + boxesOf(i), 0), discharge)
  const used = new Array<number>(spec.bays).fill(0)
  const inBay = (bay: number, i: number): LoadBookedCell | null => {
    const kind = cellKindOf(units[i].boxes)
    const box = units[i].boxes[0]
    if (kind === 'lone') {
      const done = loneAftFor(stacks, classOf(box), podOf(box), (s) => s.bay === bay)
      if (done) return completeLoneAft(done)
    }
    const best = tierFirstStackIn(spec, stacks, bay, kind, false)
    return best ? stackOn(best, units[i], kind) : null
  }
  for (const i of laden) {
    const open = bays.filter((b) => used[b] < share[b]).sort((a, b) => used[a] / share[a] - used[b] / share[b] || a - b)
    const rest = bays.filter((b) => used[b] >= share[b]).sort((a, b) => bayMoves(discharge, used, a) - bayMoves(discharge, used, b) || a - b)
    for (const bay of [...open, ...rest]) {
      out[i] = inBay(bay, i)
      if (out[i]) {
        used[bay] += boxesOf(i)
        break
      }
    }
    out[i] ??= bookBottomUp(free, units[i])
  }
}

/** The `grouped` laden pass: sort the laden units by profile and lay them along the bay sections, each bay up to its share. */
function bookLaden(free: LoadFreeCells, units: readonly LoadBookingUnit[], { ports, discharge }: VesselLoadContext, out: (LoadBookedCell | null)[]): void {
  const { spec } = free
  const kindOf = (i: number) => cellKindOf(units[i].boxes)
  const boxesOf = (i: number) => units[i].boxes.length
  const laden = sortedLaden(units, ports)

  const stacks = [...free.stacks.values()]
  const bays = [...new Set(stacks.map((s) => s.bay))].sort((a, b) => a - b)
  const share = bayShares(free, bays, laden.reduce((n, i) => n + boxesOf(i), 0), discharge)
  // sections in bay order, hold before deck
  const sections = bays.flatMap((bay) => [false, true].map((deck) => ({ bay, stacks: stacks.filter((s) => s.bay === bay && s.deck === deck).sort((a, b) => a.row - b.row) })))
  /** The lowest stack of a section that takes `kind` on top (ties: lowest row). */
  const lowest = (section: FreeStack[], kind: CellKind): FreeStack | null => {
    let best: FreeStack | null = null
    for (const st of section) if (!st.empties && hasRoom(spec, st) && stackAccepts(st.state, kind) && (!best || st.next < best.next)) best = st
    return best
  }
  const used = new Array<number>(spec.bays).fill(0)
  const rest: number[] = []
  let at = 0
  for (const i of laden) {
    const kind = kindOf(i)
    const box = units[i].boxes[0]
    // a lone 20 completes a half of its own POD in a bay still under its share
    const done = kind === 'lone' ? loneAftFor(stacks, classOf(box), podOf(box), (s) => used[s.bay] < share[s.bay]) : null
    if (done) {
      used[done.bay] += boxesOf(i)
      out[i] = completeLoneAft(done)
      continue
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
    used[st.bay] += boxesOf(i)
    out[i] = stackOn(st, units[i], kind)
    // a twin pair over the bay's share: the later bay with the most moves (discharge plus share, #437) gives the box
    // up, so the total holds
    const over = used[st.bay] - share[st.bay]
    if (over > 0) {
      share[st.bay] = used[st.bay]
      const later = bays.filter((b) => b > st.bay && share[b] - used[b] >= over)
      const from = later.reduce<number | null>((m, b) => (m === null || bayMoves(discharge, share, b) > bayMoves(discharge, share, m) ? b : m), null)
      if (from !== null) share[from] -= over
    }
  }
  // a unit no bay's share took (a 20 where only 40 stacks are left): the section with room in the bay with the fewest
  // moves so far (discharge plus laden load; ties: bay order, hold first), then bottom-up (a lone 20 there completes
  // another POD's half last)
  const movesOf = (bay: number) => bayMoves(discharge, used, bay)
  for (const i of rest) {
    const kind = kindOf(i)
    let best: FreeStack | null = null
    for (const s of sections) {
      if (best && movesOf(s.bay) >= movesOf(best.bay)) continue
      best = lowest(s.stacks, kind) ?? best
    }
    if (best) {
      used[best.bay] += boxesOf(i)
      out[i] = stackOn(best, units[i], kind)
    } else out[i] = bookBottomUp(free, units[i])
  }
}

/** The `grouped` empties pass: the top band, one requirement in the bay with the most free cells. */
function bookEmpties(free: LoadFreeCells, units: readonly LoadBookingUnit[], out: (LoadBookedCell | null)[]): void {
  const stacks = [...free.stacks.values()]
  const bays = [...new Set(stacks.map((s) => s.bay))].sort((a, b) => a - b)
  let req: number | undefined
  units.forEach((u, i) => {
    const r = u.boxes[0].emptyReq
    if (r === undefined) return
    if (r !== req) {
      req = r
      const room = bays.map((bay) => bayRoomOf(free.spec, stacks, bay))
      free.cursor = bays[room.indexOf(Math.max(...room))] ?? 0
    }
    out[i] = bookBottomUp(free, u)
  })
}

function bookBottomUp(free: LoadFreeCells, unit: LoadBookingUnit): LoadBookedCell | null {
  const { spec } = free
  const kind = cellKindOf(unit.boxes)
  const cls = classOf(unit.boxes[0])
  const isEmpty = unit.boxes[0].emptyReq !== undefined
  // `grouped` completes a half of the unit's own POD first and another POD's only when no stack takes a new lone 20
  const grouped = byProfileStowage(free.rule)
  if (kind === 'lone') {
    const done = loneAftFor(free.stacks.values(), cls, grouped ? podOf(unit.boxes[0]) : undefined)
    if (done) return completeLoneAft(done)
  }
  for (let tries = 0; tries < spec.bays; tries++) {
    const bay = (free.cursor + tries) % spec.bays
    let best: FreeStack | null = null
    for (const st of free.stacks.values()) {
      if (st.bay !== bay || (st.empties && !isEmpty) || !hasRoom(spec, st) || !stackAccepts(st.state, kind)) continue
      if (!best || (Number(st.deck) - Number(best.deck) || st.next - best.next || st.row - best.row) < 0) best = st
    }
    if (!best) continue
    free.cursor = isEmpty ? bay : (bay + 1) % spec.bays
    return stackOn(best, unit, kind)
  }
  const last = grouped && kind === 'lone' ? loneAftFor(free.stacks.values(), cls) : null
  return last ? completeLoneAft(last) : null
}
